use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::{get_associated_token_address_with_program_id, AssociatedToken},
    token_interface::{self, CloseAccount, TransferChecked},
};

use crate::constants::*;
use crate::error::ErrorCode;
// require_ax_active replaced by Active | stale Disputed check
use crate::instructions::pnft;
use crate::state::{AxStatus, AxSwap};

/// Return own leg only; no fee. Deal stays Active.
#[derive(Accounts)]
#[instruction(deal_id: u64, leg: u8)]
pub struct ReclaimAx<'info> {
    #[account(mut)]
    pub party: Signer<'info>,

    /// CHECK: mint (Ax key if SOL)
    pub mint: UncheckedAccount<'info>,

    /// CHECK: party ATA or party wallet for SOL
    #[account(mut)]
    pub party_token_account: UncheckedAccount<'info>,

    /// CHECK: ax vault ATA or Ax PDA for SOL
    #[account(mut)]
    pub ax_token_account: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [AX_SEED, deal_id.to_le_bytes().as_ref(), ax.user_a.as_ref(), ax.user_b.as_ref()],
        bump = ax.bump,
        constraint = ax.deal_id == deal_id @ ErrorCode::InvalidDealId,
        // Active: normal reclaim. Disputed: only after DISPUTE_STALE_SECONDS (checked in handler).
        constraint = (ax.status == AxStatus::Active || ax.status == AxStatus::Disputed)
            @ ErrorCode::AxNotActive
    )]
    pub ax: Account<'info, AxSwap>,

    /// CHECK: token program or system program
    pub token_program: UncheckedAccount<'info>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn reclaim_ax_handler<'info>(ctx: Context<'info, ReclaimAx<'info>>, deal_id: u64, leg: u8) -> Result<()> {
    {
        let ax = &ctx.accounts.ax;
        match ax.status {
            crate::state::AxStatus::Active => {}
            crate::state::AxStatus::Disputed => {
                let now = Clock::get()?.unix_timestamp;
                require!(ax.disputed_at > 0, ErrorCode::AxNotDisputed);
                require!(
                    now >= ax.disputed_at.saturating_add(crate::constants::DISPUTE_STALE_SECONDS),
                    ErrorCode::DisputeNotStale
                );
            }
            _ => return err!(ErrorCode::AxNotActive),
        }
    }
    require!(leg == 0 || leg == 1, ErrorCode::AxInvalidLeg);

    let (expected_party, asset_type, mint_key, locked, funded, decimals, token_program_key) =
        if leg == 0 {
            (
                ctx.accounts.ax.user_a,
                ctx.accounts.ax.asset_type_a,
                ctx.accounts.ax.mint_a,
                ctx.accounts.ax.locked_a,
                ctx.accounts.ax.funded_a,
                ctx.accounts.ax.decimals_a,
                ctx.accounts.ax.token_program_a,
            )
        } else {
            (
                ctx.accounts.ax.user_b,
                ctx.accounts.ax.asset_type_b,
                ctx.accounts.ax.mint_b,
                ctx.accounts.ax.locked_b,
                ctx.accounts.ax.funded_b,
                ctx.accounts.ax.decimals_b,
                ctx.accounts.ax.token_program_b,
            )
        };

    require!(funded && locked > 0, ErrorCode::AxLegNotFunded);
    require_keys_eq!(ctx.accounts.party.key(), expected_party, ErrorCode::AxUnauthorizedReclaim);

    if asset_type.is_cnft() {
        return err!(ErrorCode::CnftRequiresBubblegum);
    }

    let deal_bytes = deal_id.to_le_bytes();
    let seeds: &[&[u8]] = &[
        AX_SEED,
        deal_bytes.as_ref(),
        ctx.accounts.ax.user_a.as_ref(),
        ctx.accounts.ax.user_b.as_ref(),
        &[ctx.accounts.ax.bump],
    ];

    // Defer native SOL (and NFT sol fee below) until after any token CPIs.
    let mut pending: Vec<(AccountInfo<'_>, u64)> = Vec::new();
    let ax_ai = ctx.accounts.ax.to_account_info();
    let party_ai = ctx.accounts.party.to_account_info();

    if asset_type.is_native_sol() {
        pending.push((party_ai.clone(), locked));
    } else if asset_type.uses_token_account() {
        require_keys_eq!(ctx.accounts.mint.key(), mint_key, ErrorCode::InvalidTokenMint);
        let expected_party_ata = get_associated_token_address_with_program_id(
            &expected_party,
            &mint_key,
            &token_program_key,
        );
        require_keys_eq!(
            ctx.accounts.party_token_account.key(),
            expected_party_ata,
            ErrorCode::InvalidTokenAccount
        );
        let expected_ax_ata = get_associated_token_address_with_program_id(
            &ctx.accounts.ax.key(),
            &mint_key,
            &token_program_key,
        );
        require_keys_eq!(
            ctx.accounts.ax_token_account.key(),
            expected_ax_ata,
            ErrorCode::InvalidEscrowTokenAccount
        );

        if pnft::is_pnft(asset_type) {
            pnft::require_pnft_remaining_if_needed(asset_type, ctx.remaining_accounts)?;
            let pnft_accounts = &ctx.remaining_accounts[..pnft::PNFT_REMAINING_LEN];
            pnft::transfer_pnft(
                locked,
                false,
                &[seeds],
                ctx.accounts.ax_token_account.to_account_info(),
                ctx.accounts.mint.to_account_info(),
                ctx.accounts.party_token_account.to_account_info(),
                ctx.accounts.party.to_account_info(),
                ctx.accounts.ax.to_account_info(),
                ctx.accounts.party.to_account_info(),
                ctx.accounts.system_program.to_account_info(),
                ctx.accounts.token_program.to_account_info(),
                ctx.accounts.associated_token_program.to_account_info(),
                pnft_accounts,
            )?;
        } else {
            token_interface::transfer_checked(
                CpiContext::new_with_signer(
                    ctx.accounts.token_program.key(),
                    TransferChecked {
                        from: ctx.accounts.ax_token_account.to_account_info(),
                        mint: ctx.accounts.mint.to_account_info(),
                        to: ctx.accounts.party_token_account.to_account_info(),
                        authority: ctx.accounts.ax.to_account_info(),
                    },
                    &[seeds],
                ),
                locked,
                decimals,
            )?;
        }
        token_interface::close_account(CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            CloseAccount {
                account: ctx.accounts.ax_token_account.to_account_info(),
                destination: ctx.accounts.party.to_account_info(),
                authority: ctx.accounts.ax.to_account_info(),
            },
            &[seeds],
        ))?;
    } else {
        return err!(ErrorCode::UnsupportedAssetTypeForPath);
    }

    if leg == 0 {
        ctx.accounts.ax.funded_a = false;
        ctx.accounts.ax.locked_a = 0;
    } else {
        ctx.accounts.ax.funded_b = false;
        ctx.accounts.ax.locked_b = 0;
    }
    // Clock starts only when both legs are funded; clear so re-fund sets a new window.
    ctx.accounts.ax.both_funded_at = 0;
    msg!("Ax leg {} reclaimed (no fee)", leg);
    // Return SOL fee for this leg if NFT — after token CPIs
    let sol_fee = if leg == 0 { ctx.accounts.ax.sol_fee_locked_a } else { ctx.accounts.ax.sol_fee_locked_b };
    if sol_fee > 0 {
        pending.push((party_ai.clone(), sol_fee));
        if leg == 0 {
            ctx.accounts.ax.sol_fee_locked_a = 0;
        } else {
            ctx.accounts.ax.sol_fee_locked_b = 0;
        }
    }

    for (dest, amt) in pending.iter() {
        if *amt == 0 {
            continue;
        }
        let mut ax_lamports = ax_ai.try_borrow_mut_lamports()?;
        **ax_lamports = (**ax_lamports)
            .checked_sub(*amt)
            .ok_or(ErrorCode::MathOverflow)?;
        drop(ax_lamports);
        let mut d = dest.try_borrow_mut_lamports()?;
        **d = (**d).checked_add(*amt).ok_or(ErrorCode::MathOverflow)?;
    }

    Ok(())
}
