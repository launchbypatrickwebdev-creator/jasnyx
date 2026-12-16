use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::ErrorCode;
use crate::state::{AssetType, Escrow, EscrowOrigin, EscrowStatus};

/// Admin settles a disputed SOL escrow in favor of the buyer.
#[derive(Accounts)]
#[instruction(deal_id: u64, milestone_index: u8, initiator: Pubkey)]
pub struct AdminResolveRefund<'info> {
    #[account(
        mut,
        address = TRUSTLAYER_ADMIN @ ErrorCode::UnauthorizedAdmin
    )]
    pub admin: Signer<'info>,

    /// CHECK: Buyer receives the refund; also rent destination.
    #[account(mut)]
    pub buyer: UncheckedAccount<'info>,

    /// CHECK: Validated against escrow.initiator; receives PDA rent on close.
    #[account(mut)]
    pub initiator: UncheckedAccount<'info>,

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

pub fn admin_resolve_refund_handler(
    ctx: Context<AdminResolveRefund>,
    _deal_id: u64,
    _milestone_index: u8,
    _initiator: Pubkey,
) -> Result<()> {
    let total_locked = ctx.accounts.escrow.total_locked;
    let refund_fee = ctx.accounts.escrow.refund_fee_amount;

    require!(total_locked >= refund_fee, ErrorCode::InsufficientFeeFunds);

    if refund_fee > 0 {
        **ctx.accounts.escrow.to_account_info().try_borrow_mut_lamports()? -= refund_fee;
        **ctx.accounts.fee_receiver.to_account_info().try_borrow_mut_lamports()? += refund_fee;
    }

    let buyer_refund = total_locked
        .checked_sub(refund_fee)
        .ok_or(ErrorCode::MathOverflow)?;

    **ctx.accounts.escrow.to_account_info().try_borrow_mut_lamports()? -= buyer_refund;
    **ctx.accounts.buyer.to_account_info().try_borrow_mut_lamports()? += buyer_refund;

    ctx.accounts.escrow.status = EscrowStatus::Refunded;

    msg!("Admin resolved REFUND (SOL)");
    msg!("Buyer refund: {}", buyer_refund);
    msg!("Refund fee: {}", refund_fee);

    Ok(())
}
