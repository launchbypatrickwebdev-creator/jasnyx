use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;

use crate::constants::*;
use crate::error::ErrorCode;
use crate::instructions::ax_helpers::{apply_pending_sol_from_ax, pnft_block, refund_leg, require_ax_active, signer_may_cancel};
use crate::instructions::pnft;
use crate::state::{AxStatus, AxSwap};

/// Abort whole deal; return any funded legs; no fee.
///
/// Refund destinations are NOT caller-controlled: SOL goes to `user_a` / `user_b`, token legs go to
/// the canonical ATA of `user_a` / `user_b` (created idempotently, paid by `signer`). The vault
/// accounts, mints and token programs are bound to what the Ax PDA recorded.
#[derive(Accounts)]
#[instruction(deal_id: u64)]
pub struct CancelAx<'info> {
    #[account(mut)]
    pub signer: Signer<'info>,

    /// CHECK: user_a
    #[account(mut)]
    pub user_a: UncheckedAccount<'info>,
    /// CHECK: user_b
    #[account(mut)]
    pub user_b: UncheckedAccount<'info>,

    /// CHECK: mint A (Ax key if SOL); validated against ax.mint_a for token legs
    pub mint_a: UncheckedAccount<'info>,
    /// CHECK: mint B; validated against ax.mint_b for token legs
    pub mint_b: UncheckedAccount<'info>,

    /// CHECK: must be user_a's canonical ATA for mint A on token legs (validated in handler)
    #[account(mut)]
    pub user_a_token_account: UncheckedAccount<'info>,
    /// CHECK: must be user_b's canonical ATA for mint B on token legs (validated in handler)
    #[account(mut)]
    pub user_b_token_account: UncheckedAccount<'info>,

    /// CHECK: vault A; must be the Ax PDA's canonical ATA for mint A on token legs
    #[account(mut)]
    pub ax_token_a: UncheckedAccount<'info>,
    /// CHECK: vault B; must be the Ax PDA's canonical ATA for mint B on token legs
    #[account(mut)]
    pub ax_token_b: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [AX_SEED, deal_id.to_le_bytes().as_ref(), ax.user_a.as_ref(), ax.user_b.as_ref()],
        bump = ax.bump,
        close = user_a,
        constraint = ax.deal_id == deal_id @ ErrorCode::InvalidDealId,
        constraint = ax.user_a == user_a.key() @ ErrorCode::AxInvalidParty,
        constraint = ax.user_b == user_b.key() @ ErrorCode::AxInvalidParty,
        constraint = ax.status == AxStatus::Active @ ErrorCode::AxNotActive
    )]
    pub ax: Account<'info, AxSwap>,

    /// CHECK: token program A; validated against ax.token_program_a for token legs
    pub token_program_a: UncheckedAccount<'info>,
    /// CHECK: token program B; validated against ax.token_program_b for token legs
    pub token_program_b: UncheckedAccount<'info>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn cancel_ax_handler<'info>(ctx: Context<'info, CancelAx<'info>>, deal_id: u64) -> Result<()> {
    require_ax_active(&ctx.accounts.ax)?;
    signer_may_cancel(&ctx.accounts.ax, ctx.accounts.signer.key())?;

    if ctx.accounts.ax.asset_type_a.is_cnft() || ctx.accounts.ax.asset_type_b.is_cnft() {
        return err!(ErrorCode::CnftRequiresBubblegum);
    }

    // pNFT remaining-account blocks: A's block first when A is a pNFT, then B's (unchanged).
    let a_is_pnft = pnft::is_pnft(ctx.accounts.ax.asset_type_a);
    let b_is_pnft = pnft::is_pnft(ctx.accounts.ax.asset_type_b);
    let a_remaining: &[AccountInfo<'info>] = if a_is_pnft && ctx.accounts.ax.funded_a {
        pnft_block(ctx.remaining_accounts, 0)?
    } else {
        &[]
    };
    let b_offset = if a_is_pnft && ctx.accounts.ax.funded_a && ctx.accounts.ax.locked_a > 0 { pnft::PNFT_REMAINING_LEN } else { 0 };
    let b_remaining: &[AccountInfo<'info>] = if b_is_pnft && ctx.accounts.ax.funded_b {
        pnft_block(ctx.remaining_accounts, b_offset)?
    } else {
        &[]
    };

    let deal_bytes = deal_id.to_le_bytes();
    let seeds: &[&[u8]] = &[
        AX_SEED,
        deal_bytes.as_ref(),
        ctx.accounts.ax.user_a.as_ref(),
        ctx.accounts.ax.user_b.as_ref(),
        &[ctx.accounts.ax.bump],
    ];

    let ax_ai = ctx.accounts.ax.to_account_info();
    let signer_ai = ctx.accounts.signer.to_account_info();
    let user_a_ai = ctx.accounts.user_a.to_account_info();
    let user_b_ai = ctx.accounts.user_b.to_account_info();
    let ata_prog_ai = ctx.accounts.associated_token_program.to_account_info();
    let sys_ai = ctx.accounts.system_program.to_account_info();

    // Native SOL moves are deferred until every token CPI has finished.
    let mut pending: Vec<(AccountInfo<'info>, u64)> = Vec::new();

    // Leg A
    if ctx.accounts.ax.funded_a && ctx.accounts.ax.locked_a > 0 {
        refund_leg(
            ctx.accounts.ax.asset_type_a,
            ctx.accounts.ax.mint_a,
            ctx.accounts.ax.token_program_a,
            ctx.accounts.ax.decimals_a,
            ctx.accounts.ax.locked_a,
            0,
            seeds,
            &ax_ai,
            &user_a_ai,
            &ctx.accounts.user_a_token_account.to_account_info(),
            &ctx.accounts.ax_token_a.to_account_info(),
            &ctx.accounts.mint_a.to_account_info(),
            &ctx.accounts.token_program_a.to_account_info(),
            None,
            &signer_ai,
            &ata_prog_ai,
            &sys_ai,
            a_remaining,
            &mut pending,
        )?;
    }

    // Leg B
    if ctx.accounts.ax.funded_b && ctx.accounts.ax.locked_b > 0 {
        refund_leg(
            ctx.accounts.ax.asset_type_b,
            ctx.accounts.ax.mint_b,
            ctx.accounts.ax.token_program_b,
            ctx.accounts.ax.decimals_b,
            ctx.accounts.ax.locked_b,
            0,
            seeds,
            &ax_ai,
            &user_b_ai,
            &ctx.accounts.user_b_token_account.to_account_info(),
            &ctx.accounts.ax_token_b.to_account_info(),
            &ctx.accounts.mint_b.to_account_info(),
            &ctx.accounts.token_program_b.to_account_info(),
            None,
            &signer_ai,
            &ata_prog_ai,
            &sys_ai,
            b_remaining,
            &mut pending,
        )?;
    }

    // NFT-leg SOL fee locks — also deferred (apply after token CPIs)
    if ctx.accounts.ax.sol_fee_locked_a > 0 {
        pending.push((user_a_ai.clone(), ctx.accounts.ax.sol_fee_locked_a));
        ctx.accounts.ax.sol_fee_locked_a = 0;
    }
    if ctx.accounts.ax.sol_fee_locked_b > 0 {
        pending.push((user_b_ai.clone(), ctx.accounts.ax.sol_fee_locked_b));
        ctx.accounts.ax.sol_fee_locked_b = 0;
    }

    apply_pending_sol_from_ax(&ax_ai, &pending)?;

    ctx.accounts.ax.status = AxStatus::Cancelled;
    ctx.accounts.ax.funded_a = false;
    ctx.accounts.ax.funded_b = false;
    ctx.accounts.ax.locked_a = 0;
    ctx.accounts.ax.locked_b = 0;
    msg!("Ax cancelled — no fee");
    Ok(())
}
