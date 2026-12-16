use anchor_lang::prelude::*;
use anchor_spl::associated_token::AssociatedToken;

use crate::constants::*;
use crate::error::ErrorCode;
use crate::instructions::ax_helpers::{apply_pending_sol_from_ax, pnft_block, refund_leg};
use crate::instructions::pnft;
use crate::state::{AssetType, AxStatus, AxSwap};

/// Admin force-return both legs. A refund fee (DEFAULT_REFUND_FEE_BPS of the locked amount) is taken
/// from a fungible / SOL leg only when that leg carries a platform fee.
///
/// Refund destinations are the canonical ATAs of `user_a` / `user_b` (SOL goes to the wallets),
/// vaults / mints / token programs are bound to the Ax PDA's recorded values, and pNFT legs are
/// returned through Token Metadata TransferV1.
///
/// Remaining accounts:
///  - pNFT legs: A's 8-account block first when A is a pNFT, then B's block (same as `cancel_ax`).
///    A block is only required for a leg that is funded.
///  - SPL <-> SPL with a platform fee on both legs: remaining_accounts[0] = leg B's fee ATA.
#[derive(Accounts)]
#[instruction(deal_id: u64)]
pub struct AdminResolveRefundAx<'info> {
    #[account(mut, address = TRUSTLAYER_ADMIN @ ErrorCode::UnauthorizedAdmin)]
    pub admin: Signer<'info>,

    /// CHECK: user_a
    #[account(mut)]
    pub user_a: UncheckedAccount<'info>,
    /// CHECK: user_b
    #[account(mut)]
    pub user_b: UncheckedAccount<'info>,

    /// CHECK: fee receiver
    #[account(mut, address = TRUSTLAYER_FEE_RECEIVER @ ErrorCode::InvalidFeeReceiver)]
    pub fee_receiver: UncheckedAccount<'info>,

    /// CHECK: mint A; pass Ax PDA when leg A is NativeSol; validated against ax.mint_a for token legs
    pub mint_a: UncheckedAccount<'info>,
    /// CHECK: mint B; pass Ax PDA when leg B is NativeSol; validated against ax.mint_b for token legs
    pub mint_b: UncheckedAccount<'info>,

    /// CHECK: user_a's canonical ATA for mint A on token legs (validated); unused for SOL
    #[account(mut)]
    pub user_a_token_account: UncheckedAccount<'info>,
    /// CHECK: user_b's canonical ATA for mint B on token legs (validated); unused for SOL
    #[account(mut)]
    pub user_b_token_account: UncheckedAccount<'info>,
    /// CHECK: fee receiver ATA for the refund fee mint (validated), or fee_receiver pubkey when fee is SOL
    #[account(mut)]
    pub fee_token: UncheckedAccount<'info>,

    /// CHECK: Ax vault for leg A; must be the Ax PDA's canonical ATA on token legs
    #[account(mut)]
    pub ax_token_a: UncheckedAccount<'info>,
    /// CHECK: Ax vault for leg B; must be the Ax PDA's canonical ATA on token legs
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
        constraint = ax.status == AxStatus::Disputed @ ErrorCode::AxNotDisputed
    )]
    pub ax: Account<'info, AxSwap>,

    /// CHECK: token program for leg A, or system program id when leg A is NativeSol
    pub token_program_a: UncheckedAccount<'info>,
    /// CHECK: token program for leg B, or system program id when leg B is NativeSol
    pub token_program_b: UncheckedAccount<'info>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn admin_resolve_refund_ax_handler<'info>(
    ctx: Context<'info, AdminResolveRefundAx<'info>>,
    deal_id: u64,
) -> Result<()> {
    require!(ctx.accounts.ax.status == AxStatus::Disputed, ErrorCode::AxNotDisputed);
    if ctx.accounts.ax.asset_type_a.is_cnft() || ctx.accounts.ax.asset_type_b.is_cnft() {
        return err!(ErrorCode::CnftRequiresBubblegum);
    }

    let a_active = ctx.accounts.ax.funded_a && ctx.accounts.ax.locked_a > 0;
    let b_active = ctx.accounts.ax.funded_b && ctx.accounts.ax.locked_b > 0;
    let a_is_pnft = pnft::is_pnft(ctx.accounts.ax.asset_type_a);
    let b_is_pnft = pnft::is_pnft(ctx.accounts.ax.asset_type_b);

    if a_active && ctx.accounts.ax.asset_type_a.is_nft_family() {
        let expected = ctx.accounts.ax.settlement_fee_a
            .checked_add(ctx.accounts.ax.settlement_fee_a / 2)
            .ok_or(ErrorCode::MathOverflow)?;
        require!(ctx.accounts.ax.sol_fee_locked_a == expected, ErrorCode::InsufficientEscrowBalance);
    }
    if b_active && ctx.accounts.ax.asset_type_b.is_nft_family() {
        let expected = ctx.accounts.ax.settlement_fee_b
            .checked_add(ctx.accounts.ax.settlement_fee_b / 2)
            .ok_or(ErrorCode::MathOverflow)?;
        require!(ctx.accounts.ax.sol_fee_locked_b == expected, ErrorCode::InsufficientEscrowBalance);
    }

    let a_remaining: &[AccountInfo<'info>] = if a_is_pnft && a_active {
        pnft_block(ctx.remaining_accounts, 0)?
    } else {
        &[]
    };
    let b_offset = if a_is_pnft && a_active { pnft::PNFT_REMAINING_LEN } else { 0 };
    let b_remaining: &[AccountInfo<'info>] = if b_is_pnft && b_active {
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
    let admin_ai = ctx.accounts.admin.to_account_info();
    let user_a_ai = ctx.accounts.user_a.to_account_info();
    let user_b_ai = ctx.accounts.user_b.to_account_info();
    let fee_receiver_ai = ctx.accounts.fee_receiver.to_account_info();
    let fee_token_a_ai = ctx.accounts.fee_token.to_account_info();
    let ata_prog_ai = ctx.accounts.associated_token_program.to_account_info();
    let sys_ai = ctx.accounts.system_program.to_account_info();

    // SPL <-> SPL with a fee on both legs: leg B's fee ATA is remaining_accounts[0].
    let dual_spl_fee = ctx.accounts.ax.asset_type_a == AssetType::Spl
        && ctx.accounts.ax.asset_type_b == AssetType::Spl
        && ctx.accounts.ax.settlement_fee_a > 0
        && ctx.accounts.ax.settlement_fee_b > 0;
    let fee_token_b_ai: AccountInfo<'info> = if dual_spl_fee && b_active {
        require!(!ctx.remaining_accounts.is_empty(), ErrorCode::InvalidTokenAccount);
        ctx.remaining_accounts[0].clone()
    } else {
        fee_token_a_ai.clone()
    };

    // Use stored per-leg refund fees, never calculate a percentage from locked amounts.
    let refund_fee_a = if ctx.accounts.ax.asset_type_a.is_fungible() { ctx.accounts.ax.settlement_fee_a / 2 } else { 0 };
    let refund_fee_b = if ctx.accounts.ax.asset_type_b.is_fungible() { ctx.accounts.ax.settlement_fee_b / 2 } else { 0 };

    // Defer all native SOL until after token CPIs (same class as ReleaseAx / CancelAx).
    let mut pending: Vec<(AccountInfo<'info>, u64)> = Vec::new();

    if a_active {
        refund_leg(
            ctx.accounts.ax.asset_type_a,
            ctx.accounts.ax.mint_a,
            ctx.accounts.ax.token_program_a,
            ctx.accounts.ax.decimals_a,
            ctx.accounts.ax.locked_a,
            refund_fee_a,
            seeds,
            &ax_ai,
            &user_a_ai,
            &ctx.accounts.user_a_token_account.to_account_info(),
            &ctx.accounts.ax_token_a.to_account_info(),
            &ctx.accounts.mint_a.to_account_info(),
            &ctx.accounts.token_program_a.to_account_info(),
            Some((&fee_receiver_ai, &fee_token_a_ai)),
            &admin_ai,
            &ata_prog_ai,
            &sys_ai,
            a_remaining,
            &mut pending,
        )?;
    }

    if b_active {
        refund_leg(
            ctx.accounts.ax.asset_type_b,
            ctx.accounts.ax.mint_b,
            ctx.accounts.ax.token_program_b,
            ctx.accounts.ax.decimals_b,
            ctx.accounts.ax.locked_b,
            refund_fee_b,
            seeds,
            &ax_ai,
            &user_b_ai,
            &ctx.accounts.user_b_token_account.to_account_info(),
            &ctx.accounts.ax_token_b.to_account_info(),
            &ctx.accounts.mint_b.to_account_info(),
            &ctx.accounts.token_program_b.to_account_info(),
            Some((&fee_receiver_ai, &fee_token_b_ai)),
            &admin_ai,
            &ata_prog_ai,
            &sys_ai,
            b_remaining,
            &mut pending,
        )?;
    }

    // NFT/pNFT SOL reserves — queue after token CPIs
    let sol_a = ctx.accounts.ax.sol_fee_locked_a;
    if sol_a > 0 {
        let nft_refund = if ctx.accounts.ax.asset_type_a.is_nft_family() { ctx.accounts.ax.settlement_fee_a / 2 } else { 0 };
        require!(sol_a >= nft_refund, ErrorCode::InsufficientFeeFunds);
        if nft_refund > 0 {
            pending.push((fee_receiver_ai.clone(), nft_refund));
        }
        let return_a = sol_a.checked_sub(nft_refund).ok_or(ErrorCode::MathOverflow)?;
        if return_a > 0 {
            pending.push((user_a_ai.clone(), return_a));
        }
        ctx.accounts.ax.sol_fee_locked_a = 0;
    }
    let sol_b = ctx.accounts.ax.sol_fee_locked_b;
    if sol_b > 0 {
        let nft_refund = if ctx.accounts.ax.asset_type_b.is_nft_family() { ctx.accounts.ax.settlement_fee_b / 2 } else { 0 };
        require!(sol_b >= nft_refund, ErrorCode::InsufficientFeeFunds);
        if nft_refund > 0 {
            pending.push((fee_receiver_ai.clone(), nft_refund));
        }
        let return_b = sol_b.checked_sub(nft_refund).ok_or(ErrorCode::MathOverflow)?;
        if return_b > 0 {
            pending.push((user_b_ai.clone(), return_b));
        }
        ctx.accounts.ax.sol_fee_locked_b = 0;
    }

    apply_pending_sol_from_ax(&ax_ai, &pending)?;

    ctx.accounts.ax.status = AxStatus::Refunded;
    msg!("Admin Ax refund complete");
    Ok(())
}
