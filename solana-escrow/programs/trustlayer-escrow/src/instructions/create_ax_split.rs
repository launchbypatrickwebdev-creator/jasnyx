use anchor_lang::prelude::*;

use crate::error::ErrorCode;
use crate::instructions::asset_validate::{require_fee_within_cap, require_fungible_fee_floor, require_min_sol_principal, require_nft_amount, validate_asset};
use crate::instructions::create_ax::CreateAx;
use crate::instructions::create_escrow::validate_creation;
use crate::state::{AssetType, AxReleaseMode, AxStatus, FeePayer};

/// Ax create with EXPLICIT per-leg platform fees (no halving of one number).
///
/// `fee_a` is in leg A's fee asset units, `fee_b` in leg B's:
///   - SOL leg            -> lamports
///   - SPL leg            -> that mint's base units
///   - NFT / pNFT / cNFT  -> lamports (SOL pulled from that user's wallet, never from the NFT)
///
/// The program does not price anything: the app computes fee_a / fee_b from the
/// agreed valuations (e.g. 0.5% of each side's base) and the chain only enforces them.
/// Same accounts + PDA seeds as `create_ax`; fund / release / cancel / reclaim / admin
/// paths work unchanged because they read `settlement_fee_a` / `settlement_fee_b`.
pub fn create_ax_split_handler(
    ctx: Context<CreateAx>,
    deal_id: u64,
    amount_a: u64,
    amount_b: u64,
    fee_a: u64,
    fee_b: u64,
    release_mode: AxReleaseMode,
    release_authority: Pubkey,
    user_a_settlement_destination: Pubkey,
    user_b_settlement_destination: Pubkey,
    expiry_timestamp: i64,
    earliest_settlement_timestamp: i64,
    asset_type_a: AssetType,
    asset_type_b: AssetType,
    mint_a: Pubkey,
    mint_b: Pubkey,
    token_program_a: Pubkey,
    token_program_b: Pubkey,
    fee_payer: FeePayer,
    cnft_nonce_a: u64,
    cnft_nonce_b: u64,
    cnft_tree_a: Pubkey,
    cnft_tree_b: Pubkey,
    nft_asset_id_a: Pubkey,
    nft_asset_id_b: Pubkey,
) -> Result<()> {
    require_keys_eq!(ctx.accounts.payer.key(), ctx.accounts.user_a.key(), ErrorCode::AxInvalidParty);
    let now = Clock::get()?.unix_timestamp;
    validate_creation(amount_a, deal_id, expiry_timestamp, now)?;
    // Fungible / SOL legs must be strictly positive. NFT family: amount == 1 via require_nft_amount.
    if !asset_type_a.is_nft_family() {
        require!(amount_a > 0, ErrorCode::InvalidAmount);
    }
    if !asset_type_b.is_nft_family() {
        require!(amount_b > 0, ErrorCode::InvalidAmount);
    }
    require!(asset_type_a != AssetType::Cnft && asset_type_b != AssetType::Cnft, ErrorCode::CnftRequiresBubblegum);
    require_nft_amount(asset_type_a, amount_a)?;
    require_nft_amount(asset_type_b, if asset_type_b.is_nft_family() { 1 } else { amount_b })?;

    require_keys_neq!(ctx.accounts.user_a.key(), ctx.accounts.user_b.key(), ErrorCode::AxInvalidParty);

    let (norm_a, dec_a, tp_a) = validate_asset(asset_type_a, mint_a, 0, token_program_a)?;
    let (norm_b, dec_b, tp_b) = validate_asset(asset_type_b, mint_b, 0, token_program_b)?;

    if asset_type_a.is_fungible() && asset_type_b.is_fungible() && !asset_type_a.is_native_sol() && !asset_type_b.is_native_sol() {
        require_keys_neq!(norm_a, norm_b, ErrorCode::AxMintsMustDiffer);
    }

    // Both legs pay their own settlement fee from day one.
    require!(fee_a > 0 && fee_b > 0, ErrorCode::InvalidSettlementFee);
    require_min_sol_principal(asset_type_a, amount_a)?;
    require_min_sol_principal(asset_type_b, amount_b)?;
    if asset_type_a.is_fungible() && !asset_type_a.is_nft_family() {
        require_fungible_fee_floor(amount_a, fee_a, crate::constants::DEFAULT_SETTLEMENT_FEE_BPS / 2)?;
    }
    if asset_type_b.is_fungible() && !asset_type_b.is_nft_family() {
        require_fungible_fee_floor(amount_b, fee_b, crate::constants::DEFAULT_SETTLEMENT_FEE_BPS / 2)?;
    }


    // Two different SPL fee mints are supported: release / admin refund take leg A's fee ATA
    // from `fee_token` and leg B's fee ATA from `remaining_accounts[0]`.

    // Sanity caps (the app still prices the deal; the chain only rejects absurd values):
    //  - Fungible/SOL leg: fee is paid in that asset, at most MAX_FEE_BPS of that leg's amount.
    //  - NFT leg: fee is SOL lamports from the wallet, at most MAX_NFT_SOL_FEE_LAMPORTS.
    if fee_a > 0 {
        require_fee_within_cap(asset_type_a, amount_a, fee_a)?;
    }
    if fee_b > 0 {
        require_fee_within_cap(asset_type_b, amount_b, fee_b)?;
    }

    match release_mode {
        AxReleaseMode::Parties => {}
        AxReleaseMode::Authority | AxReleaseMode::AuthorityOrParties => {
            require!(release_authority != Pubkey::default(), ErrorCode::AxInvalidReleaseMode);
        }
    }

    if earliest_settlement_timestamp != 0 {
        require!(earliest_settlement_timestamp < expiry_timestamp, ErrorCode::InvalidDeadline);
    }

    // V1 has no alternate settlement destinations: each party receives into its own wallet.
    require_keys_eq!(user_a_settlement_destination, ctx.accounts.user_a.key(), ErrorCode::AxInvalidParty);
    require_keys_eq!(user_b_settlement_destination, ctx.accounts.user_b.key(), ErrorCode::AxInvalidParty);
    let dest_a = ctx.accounts.user_a.key();
    let dest_b = ctx.accounts.user_b.key();

    // Informational only (nothing on-chain branches on it): 0 = A only, 1 = B only, 2 = both.
    let fee_source_leg: u8 = if fee_a > 0 && fee_b > 0 {
        2
    } else if fee_a > 0 {
        0
    } else {
        1
    };

    let ax = &mut ctx.accounts.ax;
    ax.deal_id = deal_id;
    ax.user_a = ctx.accounts.user_a.key();
    ax.user_b = ctx.accounts.user_b.key();
    ax.asset_type_a = asset_type_a;
    ax.asset_type_b = asset_type_b;
    ax.mint_a = norm_a;
    ax.mint_b = norm_b;
    ax.decimals_a = dec_a;
    ax.decimals_b = dec_b;
    ax.token_program_a = tp_a;
    ax.token_program_b = tp_b;
    ax.amount_a = if asset_type_a.is_nft_family() { 1 } else { amount_a };
    ax.amount_b = if asset_type_b.is_nft_family() { 1 } else { amount_b };
    ax.settlement_fee_bps = 0;
    // Legacy compatibility field only; fee_a / fee_b are authoritative for split Ax deals.
    ax.settlement_fee_amount = 0;
    ax.settlement_fee_a = fee_a;
    ax.settlement_fee_b = fee_b;
    ax.sol_fee_locked_a = 0;
    ax.sol_fee_locked_b = 0;
    ax.fee_source_leg = fee_source_leg;
    ax.fee_payer = fee_payer;
    ax.release_mode = release_mode;
    ax.release_authority = release_authority;
    ax.user_a_settlement_destination = dest_a;
    ax.user_b_settlement_destination = dest_b;
    ax.expiry_timestamp = expiry_timestamp;
    ax.earliest_settlement_timestamp = earliest_settlement_timestamp;
    ax.funded_a = false;
    ax.funded_b = false;
    ax.both_funded_at = 0;
    ax.disputed_at = 0;
    let duration = expiry_timestamp.saturating_sub(now);
    require!(duration > 0, ErrorCode::InvalidDeadline);
    ax.expiry_duration_seconds = duration;
    ax.locked_a = 0;
    ax.locked_b = 0;
    ax.status = AxStatus::Active;
    ax.created_at = now;
    ax.bump = ctx.bumps.ax;
    ax.cnft_nonce_a = cnft_nonce_a;
    ax.cnft_nonce_b = cnft_nonce_b;
    ax.cnft_tree_a = cnft_tree_a;
    ax.cnft_tree_b = cnft_tree_b;
    ax.nft_asset_id_a = nft_asset_id_a;
    ax.nft_asset_id_b = nft_asset_id_b;

    msg!(
        "Ax split created deal={} fee_a={} fee_b={} fee_payer={:?}",
        deal_id,
        fee_a,
        fee_b,
        fee_payer
    );
    Ok(())
}
