use anchor_lang::prelude::*;

use crate::constants::AX_SEED;
use crate::error::ErrorCode;
use crate::state::{AxStatus, AxSwap};

#[derive(Accounts)]
#[instruction(deal_id: u64)]
pub struct OpenDisputeAx<'info> {
    pub opener: Signer<'info>,
    /// CHECK: bound to stored user_a
    pub user_a: UncheckedAccount<'info>,
    /// CHECK: bound to stored user_b
    pub user_b: UncheckedAccount<'info>,
    #[account(
        mut,
        seeds = [AX_SEED, deal_id.to_le_bytes().as_ref(), ax.user_a.as_ref(), ax.user_b.as_ref()],
        bump = ax.bump,
        constraint = ax.deal_id == deal_id @ ErrorCode::InvalidDealId,
        constraint = ax.user_a == user_a.key() @ ErrorCode::AxInvalidParty,
        constraint = ax.user_b == user_b.key() @ ErrorCode::AxInvalidParty,
        constraint = ax.status == AxStatus::Active @ ErrorCode::AxNotActive,
    )]
    pub ax: Account<'info, AxSwap>,
}

pub fn open_dispute_ax_handler(ctx: Context<OpenDisputeAx>, _deal_id: u64) -> Result<()> {
    let ax = &mut ctx.accounts.ax;
    let opener = ctx.accounts.opener.key();
    // Own leg must be funded (prevents unfunded counterparty freeze).
    let opener_funded = if opener == ax.user_a {
        ax.funded_a
    } else if opener == ax.user_b {
        ax.funded_b
    } else {
        return err!(ErrorCode::UnauthorizedDisputeOpener);
    };
    require!(opener_funded, ErrorCode::AxLegNotFunded);

    let now = Clock::get()?.unix_timestamp;
    ax.status = AxStatus::Disputed;
    ax.disputed_at = now;
    msg!("Ax dispute opened by {} at {}", opener, now);
    Ok(())
}
