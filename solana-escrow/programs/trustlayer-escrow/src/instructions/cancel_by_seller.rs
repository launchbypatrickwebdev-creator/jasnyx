use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::ErrorCode;
use crate::state::{
    AssetType,
    Escrow,
    EscrowOrigin,
    EscrowStatus,
};

#[derive(Accounts)]
#[instruction(deal_id: u64, milestone_index: u8, initiator: Pubkey)]
pub struct CancelBySeller<'info> {
    #[account(mut)]
    pub seller: Signer<'info>,

    /// CHECK: Validated against escrow.buyer.
    #[account(mut)]
    pub buyer: UncheckedAccount<'info>,

    /// CHECK: Validated against escrow.initiator; receives PDA rent on close.
    #[account(mut)]
    pub initiator: UncheckedAccount<'info>,

    /// CHECK: This is the TrustLayer fee receiver wallet.
    /// It is constrained by address = TRUSTLAYER_FEE_RECEIVER.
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
        constraint = escrow.deal_id == deal_id
            @ ErrorCode::InvalidDealId,
        constraint = escrow.milestone_index == milestone_index
            @ ErrorCode::InvalidMilestone,
        constraint = escrow.initiator == initiator.key()
            @ ErrorCode::InvalidInitiator,
        constraint = escrow.seller == seller.key()
            @ ErrorCode::InvalidSeller,
        constraint = escrow.buyer == buyer.key()
            @ ErrorCode::InvalidBuyer,
        constraint = escrow.status == EscrowStatus::Active
            @ ErrorCode::EscrowNotActive,
        constraint = (
            (escrow.origin == EscrowOrigin::BuyerCreated
                && escrow.initiator == escrow.buyer)
            ||
            (escrow.origin == EscrowOrigin::SellerCreated
                && escrow.initiator == escrow.seller)
        ) @ ErrorCode::InvalidEscrowOrigin,
        constraint = escrow.asset_type == AssetType::NativeSol
            @ ErrorCode::InvalidAssetType
    )]
    pub escrow: Account<'info, Escrow>,

    pub system_program: Program<'info, System>,
}

pub fn cancel_handler(
    ctx: Context<CancelBySeller>,
    _deal_id: u64,
    _milestone_index: u8,
    _initiator: Pubkey,
) -> Result<()> {
    // =================================================
    // UNFUNDED INVOICE
    // =================================================

    if !ctx.accounts.escrow.funded {
        return err!(ErrorCode::UseCancelUnfunded);
    }

    // =================================================
    // FUNDED DEAL
    // =================================================

    let total_locked =
        ctx.accounts.escrow.total_locked;

    let cancellation_fee =
        ctx.accounts.escrow.cancellation_fee_amount;

    require!(
        total_locked >= cancellation_fee,
        ErrorCode::InsufficientFeeFunds
    );

    require!(
        ctx.accounts.escrow
            .to_account_info()
            .lamports()
            >= total_locked,
        ErrorCode::InsufficientEscrowBalance
    );

    if cancellation_fee > 0 {
        **ctx.accounts.escrow
            .to_account_info()
            .try_borrow_mut_lamports()? -=
            cancellation_fee;

        **ctx.accounts.fee_receiver
            .to_account_info()
            .try_borrow_mut_lamports()? +=
            cancellation_fee;
    }

    let buyer_refund = total_locked
        .checked_sub(cancellation_fee)
        .ok_or(ErrorCode::MathOverflow)?;

    **ctx.accounts.escrow
        .to_account_info()
        .try_borrow_mut_lamports()? -=
        buyer_refund;

    **ctx.accounts.buyer
        .to_account_info()
        .try_borrow_mut_lamports()? +=
        buyer_refund;

    ctx.accounts.escrow.status =
        EscrowStatus::CancelledBySeller;

    msg!("Seller cancelled funded escrow");
    msg!("Buyer refund: {}", buyer_refund);
    msg!(
        "Cancellation fee: {}",
        cancellation_fee
    );

    Ok(())
}