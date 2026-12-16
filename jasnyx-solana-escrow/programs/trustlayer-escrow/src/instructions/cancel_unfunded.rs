use anchor_lang::prelude::*;

use crate::error::ErrorCode;
use crate::state::{Escrow, EscrowStatus};

#[derive(Accounts)]
#[instruction(deal_id: u64, milestone_index: u8, initiator: Pubkey)]
pub struct CancelUnfunded<'info> {
    pub party: Signer<'info>,
    /// CHECK: stored PDA initiator; rent recipient and PDA seed component.
    #[account(mut)]
    pub initiator: UncheckedAccount<'info>,
    /// CHECK: validated against escrow.buyer.
    pub buyer: UncheckedAccount<'info>,
    /// CHECK: validated against escrow.seller.
    pub seller: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [b"escrow", initiator.key().as_ref(), deal_id.to_le_bytes().as_ref(), &[milestone_index]],
        bump = escrow.bump,
        close = initiator,
        constraint = escrow.deal_id == deal_id @ ErrorCode::InvalidDealId,
        constraint = escrow.milestone_index == milestone_index @ ErrorCode::InvalidMilestone,
        constraint = escrow.initiator == initiator.key() @ ErrorCode::InvalidInitiator,
        constraint = escrow.buyer == buyer.key() @ ErrorCode::InvalidBuyer,
        constraint = escrow.seller == seller.key() @ ErrorCode::InvalidSeller,
        constraint = escrow.status == EscrowStatus::Active @ ErrorCode::EscrowNotActive,
        constraint = !escrow.funded @ ErrorCode::EscrowAlreadyFunded,
        constraint = (party.key() == escrow.buyer || party.key() == escrow.seller) @ ErrorCode::UnauthorizedDisputeOpener
    )]
    pub escrow: Account<'info, Escrow>,
}

pub fn cancel_unfunded_handler(ctx: Context<CancelUnfunded>, _deal_id: u64, _milestone_index: u8, _initiator: Pubkey) -> Result<()> {
    msg!("Unfunded one-leg draft closed by {}; rent returned to initiator {}", ctx.accounts.party.key(), ctx.accounts.initiator.key());
    Ok(())
}
