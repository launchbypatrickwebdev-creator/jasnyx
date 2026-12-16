use anchor_lang::prelude::*;

use crate::constants::AX_SEED;
use crate::error::ErrorCode;
use crate::state::{AxStatus, AxSwap};

/// Close a fully unfunded Ax draft. Either party may sign. Rent returns to user_a
/// (create payer / initiator). Partial funding must use reclaim_ax / cancel_ax instead.
#[derive(Accounts)]
#[instruction(deal_id: u64)]
pub struct CancelUnfundedAx<'info> {
    pub party: Signer<'info>,

    /// CHECK: Ax user_a — initiator / rent recipient
    #[account(mut)]
    pub user_a: UncheckedAccount<'info>,
    /// CHECK: Ax user_b
    pub user_b: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [AX_SEED, deal_id.to_le_bytes().as_ref(), ax.user_a.as_ref(), ax.user_b.as_ref()],
        bump = ax.bump,
        close = user_a,
        constraint = ax.deal_id == deal_id @ ErrorCode::InvalidDealId,
        constraint = ax.user_a == user_a.key() @ ErrorCode::AxInvalidParty,
        constraint = ax.user_b == user_b.key() @ ErrorCode::AxInvalidParty,
        constraint = ax.status == AxStatus::Active @ ErrorCode::AxNotActive,
        constraint = !ax.funded_a @ ErrorCode::AxLegAlreadyFunded,
        constraint = !ax.funded_b @ ErrorCode::AxLegAlreadyFunded,
        constraint = (party.key() == ax.user_a || party.key() == ax.user_b) @ ErrorCode::UnauthorizedDisputeOpener,
    )]
    pub ax: Account<'info, AxSwap>,
}

pub fn cancel_unfunded_ax_handler(ctx: Context<CancelUnfundedAx>, _deal_id: u64) -> Result<()> {
    msg!(
        "Unfunded Ax draft closed by {}; rent to initiator {}",
        ctx.accounts.party.key(),
        ctx.accounts.user_a.key()
    );
    Ok(())
}
