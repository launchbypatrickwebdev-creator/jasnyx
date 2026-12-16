use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::ErrorCode;
use crate::instructions::create_escrow::{
    validate_creation,
};
use crate::state::{AssetType, Escrow, EscrowOrigin, EscrowStatus, FeePayer};
use crate::instructions::asset_validate::{require_fee_within_cap, require_fungible_fee_floor, require_min_sol_principal, require_nft_amount, validate_asset};

#[derive(Accounts)]
#[instruction(
    deal_id: u64,
    milestone_index: u8,
    milestone_count: u8,
    amount: u64,
    settlement_fee_amount: u64,
    buyer: Pubkey,
    deadline: i64,
    asset_type: AssetType,
    mint: Pubkey,
    fee_payer: FeePayer
)]
pub struct CreateInvoice<'info> {
    #[account(mut)]
    pub seller: Signer<'info>,

    /// CHECK: Buyer does NOT sign. Only stored as counterparty.
    pub buyer: UncheckedAccount<'info>,

    #[account(
        init,
        payer = seller,
        space = 8 + Escrow::INIT_SPACE,
        seeds = [
            b"escrow",
            seller.key().as_ref(),
            deal_id.to_le_bytes().as_ref(),
            &[milestone_index]
        ],
        bump
    )]
    pub escrow: Account<'info, Escrow>,

    pub system_program: Program<'info, System>,
}

pub fn create_invoice_handler(
    ctx: Context<CreateInvoice>,
    deal_id: u64,
    milestone_index: u8,
    milestone_count: u8,
    amount: u64,
    settlement_fee_amount: u64,
    buyer: Pubkey,
    deadline: i64,
    asset_type: AssetType,
    mint: Pubkey,
    fee_payer: FeePayer,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;

    validate_creation(amount, deal_id, deadline, now)?;
    crate::instructions::create_escrow::validate_milestone(milestone_index, milestone_count)?;

    require_keys_eq!(
        ctx.accounts.buyer.key(),
        buyer,
        ErrorCode::InvalidBuyer
    );

    require_nft_amount(asset_type, amount)?;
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
    escrow.initiator = ctx.accounts.seller.key();
    escrow.origin = EscrowOrigin::SellerCreated;
    escrow.buyer = buyer;
    escrow.seller = ctx.accounts.seller.key();

    escrow.asset_type = asset_type;
    escrow.mint = normalized_mint;
    escrow.decimals = decimals;
    escrow.token_program = token_program;

    escrow.amount = amount;
    escrow.settlement_fee_bps = DEFAULT_SETTLEMENT_FEE_BPS;
    escrow.settlement_fee_amount = settlement_fee;
    escrow.refund_fee_bps = DEFAULT_REFUND_FEE_BPS;
    escrow.refund_fee_amount = refund_fee;
    escrow.cancellation_fee_bps = 0;
    escrow.cancellation_fee_amount = cancellation_fee;
    escrow.fee_payer = fee_payer;

    // Critical invoice state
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

    msg!("TrustLayer invoice created");
    msg!("Deal ID: {}", deal_id);
    msg!("Seller: {}", ctx.accounts.seller.key());
    msg!("Buyer: {}", buyer);
    msg!("Asset: {:?}", asset_type);
    msg!("Amount: {}", amount);
    msg!("Funded: false");
    msg!("Total locked: 0");

    Ok(())
}