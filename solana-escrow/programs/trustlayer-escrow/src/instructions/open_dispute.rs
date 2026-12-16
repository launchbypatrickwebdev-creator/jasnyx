use anchor_lang::prelude::*;

use crate::error::ErrorCode;
use crate::state::{Escrow, EscrowStatus};

/// Buyer or seller freezes the escrow on-chain.
/// No money moves. Release/cancel become impossible until admin resolve.
#[derive(Accounts)]
#[instruction(deal_id: u64, milestone_index: u8, initiator: Pubkey)]
pub struct OpenDispute<'info> {
    /// Buyer or seller who opens the dispute.
    pub opener: Signer<'info>,

    /// CHECK: Validated against escrow.initiator.
    pub initiator: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [
            b"escrow",
            initiator.key().as_ref(),
            deal_id.to_le_bytes().as_ref(),
            &[milestone_index]
        ],
        bump = escrow.bump,
        constraint = escrow.deal_id == deal_id
            @ ErrorCode::InvalidDealId,
        constraint = escrow.milestone_index == milestone_index
            @ ErrorCode::InvalidMilestone,
        constraint = escrow.initiator == initiator.key()
            @ ErrorCode::InvalidInitiator,
        constraint = escrow.status == EscrowStatus::Active
            @ ErrorCode::DisputeNotAllowed,
        constraint = escrow.funded
            @ ErrorCode::EscrowNotFunded,
        constraint = escrow.total_locked > 0
            @ ErrorCode::EscrowNotFunded,
        constraint = (
            opener.key() == escrow.buyer
            || opener.key() == escrow.seller
        ) @ ErrorCode::UnauthorizedDisputeOpener
    )]
    pub escrow: Account<'info, Escrow>,
}

pub fn open_dispute_handler(
    ctx: Context<OpenDispute>,
    _deal_id: u64,
    _milestone_index: u8,
    _initiator: Pubkey,
) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let escrow = &mut ctx.accounts.escrow;

    escrow.status = EscrowStatus::Disputed;
    escrow.dispute_opened_at = now;

    msg!("TrustLayer dispute opened");
    msg!("Deal ID: {}", escrow.deal_id);
    msg!("Opener: {}", ctx.accounts.opener.key());
    msg!("Opened at: {}", now);

    Ok(())
}
