use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::ErrorCode;
use crate::state::{AssetType, Escrow, EscrowOrigin, EscrowStatus, FeePayer};
use crate::instructions::asset_validate::{require_fee_within_cap, require_fungible_fee_floor, require_min_sol_principal, require_nft_amount, validate_asset};

#[derive(Accounts)]
#[instruction(
    deal_id: u64,
    milestone_index: u8,
    milestone_count: u8,
    amount: u64,
    settlement_fee_amount: u64,
    seller: Pubkey,
    deadline: i64,
    asset_type: AssetType,
    mint: Pubkey,
    fee_payer: FeePayer
)]
pub struct CreateEscrow<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,

    /// CHECK: Seller is an address supplied by the buyer
    pub seller: UncheckedAccount<'info>,

    #[account(
        init,
        payer = buyer,
        space = 8 + Escrow::INIT_SPACE,
        seeds = [
            b"escrow",
            buyer.key().as_ref(),
            deal_id.to_le_bytes().as_ref(),
            &[milestone_index]
        ],
        bump
    )]
    pub escrow: Account<'info, Escrow>,

    pub system_program: Program<'info, System>,
}

pub fn create_escrow_handler(
    ctx: Context<CreateEscrow>,
    deal_id: u64,
    milestone_index: u8,
    milestone_count: u8,
    amount: u64,
    settlement_fee_amount: u64,
    seller: Pubkey,
    deadline: i64,
    asset_type: AssetType,
    mint: Pubkey,
    fee_payer: FeePayer,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;

    validate_creation(amount, deal_id, deadline, now)?;
    validate_milestone(milestone_index, milestone_count)?;

    require_keys_eq!(
        ctx.accounts.seller.key(),
        seller,
        ErrorCode::InvalidSeller
    );

    require_nft_amount(asset_type, amount)?;
    // token_program default classic Token; client may pass Token-2022 via mint owner at fund time
    let (normalized_mint, decimals, token_program) =
        validate_asset(asset_type, mint, 0, Pubkey::default())?;

    // Every one-leg asset requires a stored, positive settlement fee. NFT/pNFT fees are SOL lamports.
    require!(settlement_fee_amount > 0, ErrorCode::InvalidSettlementFee);
    require_min_sol_principal(asset_type, amount)?;
    require_fee_within_cap(asset_type, amount, settlement_fee_amount)?;
    if asset_type.is_fungible() && !asset_type.is_nft_family() {
        require_fungible_fee_floor(amount, settlement_fee_amount, crate::constants::DEFAULT_SETTLEMENT_FEE_BPS)?;
    }
    let settlement_fee = settlement_fee_amount;
    let refund_fee = settlement_fee / 2;
    let cancellation_fee = 0u64;

    let escrow = &mut ctx.accounts.escrow;

    escrow.deal_id = deal_id;
    escrow.milestone_index = milestone_index;
    escrow.milestone_count = milestone_count;
    escrow.initiator = ctx.accounts.buyer.key();
    escrow.origin = EscrowOrigin::BuyerCreated;
    escrow.buyer = ctx.accounts.buyer.key();
    escrow.seller = seller;

    escrow.asset_type = asset_type;
    escrow.mint = normalized_mint;
    escrow.decimals = decimals;
    escrow.token_program = token_program;

    escrow.amount = amount;
    escrow.settlement_fee_bps = DEFAULT_SETTLEMENT_FEE_BPS;
    escrow.settlement_fee_amount = settlement_fee;
    escrow.refund_fee_bps = DEFAULT_REFUND_FEE_BPS;
    escrow.refund_fee_amount = refund_fee;
    escrow.cancellation_fee_bps = DEFAULT_CANCELLATION_FEE_BPS;
    escrow.cancellation_fee_amount = cancellation_fee;
    escrow.fee_payer = fee_payer;

    escrow.funded = false;
    escrow.sol_fee_locked = 0;
    escrow.total_locked = 0;

    escrow.created_at = now;
    escrow.deadline = deadline;
    escrow.status = EscrowStatus::Active;
    escrow.dispute_opened_at = 0;
    escrow.bump = ctx.bumps.escrow;
    escrow.cnft_nonce = 0;
    escrow.cnft_tree = Pubkey::default();
    escrow.nft_asset_id = Pubkey::default();

    msg!("TrustLayer buyer-created escrow");
    msg!("Deal ID: {}", deal_id);
    msg!("Buyer: {}", ctx.accounts.buyer.key());
    msg!("Seller: {}", seller);
    msg!("Asset: {:?}", asset_type);
    msg!("Principal: {}", amount);
    msg!("Settlement fee: {}", settlement_fee);
    msg!("Funded: false");

    Ok(())
}

pub(crate) fn validate_milestone(milestone_index: u8, milestone_count: u8) -> Result<()> {
    require!(milestone_count >= MIN_MILESTONES, ErrorCode::InvalidMilestone);
    require!(milestone_count <= MAX_MILESTONES, ErrorCode::InvalidMilestone);
    require!(milestone_index < milestone_count, ErrorCode::InvalidMilestone);
    Ok(())
}

pub(crate) fn validate_creation(
    amount: u64,
    deal_id: u64,
    deadline: i64,
    now: i64,
) -> Result<()> {
    require!(amount > 0, ErrorCode::InvalidAmount);
    require!(deal_id > 0, ErrorCode::InvalidDealId);
    require!(deadline > now, ErrorCode::InvalidDeadline);

    let min_deadline = now
        .checked_add(MIN_ESCROW_DURATION_SECONDS)
        .ok_or(ErrorCode::MathOverflow)?;

    require!(deadline >= min_deadline, ErrorCode::DeadlineTooSoon);

    require!(
        DEFAULT_SETTLEMENT_FEE_BPS <= MAX_FEE_BPS,
        ErrorCode::InvalidSettlementFee
    );
    require!(
        DEFAULT_REFUND_FEE_BPS <= MAX_FEE_BPS,
        ErrorCode::InvalidRefundFee
    );
    require!(
        DEFAULT_CANCELLATION_FEE_BPS <= MAX_FEE_BPS,
        ErrorCode::InvalidCancellationFee
    );

    Ok(())
}


