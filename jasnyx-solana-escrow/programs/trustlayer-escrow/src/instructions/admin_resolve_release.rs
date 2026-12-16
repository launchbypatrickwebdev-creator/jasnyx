use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::ErrorCode;
use crate::state::{AssetType, Escrow, EscrowOrigin, EscrowStatus, FeePayer};

/// Admin settles a disputed SOL escrow in favor of the seller.
/// Mirrors `release`: Funder mode locked `amount + fee` (seller gets `amount`);
/// Receiver mode locked only `amount` (seller gets `amount - fee`, fee carved from it).
#[derive(Accounts)]
#[instruction(deal_id: u64, milestone_index: u8, initiator: Pubkey)]
pub struct AdminResolveRelease<'info> {
    #[account(
        mut,
        address = TRUSTLAYER_ADMIN @ ErrorCode::UnauthorizedAdmin
    )]
    pub admin: Signer<'info>,

    /// CHECK: Rent return target; must match escrow.buyer.
    #[account(mut)]
    pub buyer: UncheckedAccount<'info>,

    /// CHECK: Validated against escrow.initiator; receives PDA rent on close.
    #[account(mut)]
    pub initiator: UncheckedAccount<'info>,

    /// CHECK: Validated against escrow.seller.
    #[account(mut)]
    pub seller: UncheckedAccount<'info>,

    /// CHECK: TrustLayer fee receiver.
    #[account(
        mut,
        address = TRUSTLAYER_FEE_RECEIVER @ ErrorCode::InvalidFeeReceiver
    )]
    pub fee_receiver: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [
            b"escrow",
            initiator.key().as_ref(),
            deal_id.to_le_bytes().as_ref(),
            &[milestone_index]
        ],
        bump = escrow.bump,
        close = initiator,
        constraint = escrow.deal_id == deal_id @ ErrorCode::InvalidDealId,
        constraint = escrow.milestone_index == milestone_index @ ErrorCode::InvalidMilestone,
        constraint = escrow.initiator == initiator.key() @ ErrorCode::InvalidInitiator,
        constraint = escrow.buyer == buyer.key() @ ErrorCode::InvalidBuyer,
        constraint = escrow.seller == seller.key() @ ErrorCode::InvalidSeller,
        constraint = escrow.status == EscrowStatus::Disputed @ ErrorCode::EscrowNotDisputed,
        constraint = escrow.asset_type == AssetType::NativeSol @ ErrorCode::InvalidAssetType,
        constraint = escrow.funded @ ErrorCode::EscrowNotFunded,
        constraint = escrow.total_locked > 0 @ ErrorCode::EscrowNotFunded,
        constraint = (
            (escrow.origin == EscrowOrigin::BuyerCreated && escrow.initiator == escrow.buyer)
            || (escrow.origin == EscrowOrigin::SellerCreated && escrow.initiator == escrow.seller)
        ) @ ErrorCode::InvalidEscrowOrigin
    )]
    pub escrow: Account<'info, Escrow>,

    pub system_program: Program<'info, System>,
}

pub fn admin_resolve_release_handler(
    ctx: Context<AdminResolveRelease>,
    _deal_id: u64,
    _milestone_index: u8,
    _initiator: Pubkey,
) -> Result<()> {
    let amount = ctx.accounts.escrow.amount;
    let settlement_fee = ctx.accounts.escrow.settlement_fee_amount;
    let total_locked = ctx.accounts.escrow.total_locked;
    let fee_payer = ctx.accounts.escrow.fee_payer;

    // What fund_escrow / fund_invoice actually locked.
    let expected_total = match fee_payer {
        FeePayer::Funder => amount
            .checked_add(settlement_fee)
            .ok_or(ErrorCode::MathOverflow)?,
        FeePayer::Receiver => amount,
    };
    require!(
        total_locked == expected_total,
        ErrorCode::InsufficientEscrowBalance
    );

    let seller_amount = match fee_payer {
        FeePayer::Funder => amount,
        FeePayer::Receiver => amount
            .checked_sub(settlement_fee)
            .ok_or(ErrorCode::MathOverflow)?,
    };

    require!(
        ctx.accounts.escrow.to_account_info().lamports() >= total_locked,
        ErrorCode::InsufficientEscrowBalance
    );

    **ctx.accounts.escrow.to_account_info().try_borrow_mut_lamports()? -= seller_amount;
    **ctx.accounts.seller.to_account_info().try_borrow_mut_lamports()? += seller_amount;

    if settlement_fee > 0 {
        **ctx.accounts.escrow.to_account_info().try_borrow_mut_lamports()? -= settlement_fee;
        **ctx.accounts.fee_receiver.to_account_info().try_borrow_mut_lamports()? += settlement_fee;
    }

    ctx.accounts.escrow.status = EscrowStatus::Released;

    msg!("Admin resolved RELEASE (SOL)");
    msg!("Seller received: {}", seller_amount);
    msg!("Settlement fee: {}", settlement_fee);

    Ok(())
}
