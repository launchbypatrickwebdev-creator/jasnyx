use anchor_lang::prelude::*;
use anchor_lang::system_program;
use anchor_spl::{
    associated_token::{
        create_idempotent, get_associated_token_address_with_program_id, AssociatedToken,
        Create as CreateAta,
    },
    token_interface::{self, TransferChecked},
};

use crate::constants::*;
use crate::error::ErrorCode;
use crate::instructions::asset_validate::require_nft_mint_shape;
use crate::instructions::ax_helpers::require_ax_active;
use crate::instructions::pnft;
use crate::state::{AxStatus, AxSwap, FeePayer};

#[derive(Accounts)]
#[instruction(deal_id: u64, leg: u8)]
pub struct FundAx<'info> {
    #[account(mut)]
    pub funder: Signer<'info>,

    /// CHECK: optional mint account for token legs
    pub mint: UncheckedAccount<'info>,

    /// CHECK: funder token account (unused for SOL)
    #[account(mut)]
    pub funder_token_account: UncheckedAccount<'info>,

    /// CHECK: ax vault ATA (unused for SOL — lamports on ax account)
    #[account(mut)]
    pub ax_token_account: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [AX_SEED, deal_id.to_le_bytes().as_ref(), ax.user_a.as_ref(), ax.user_b.as_ref()],
        bump = ax.bump,
        constraint = ax.deal_id == deal_id @ ErrorCode::InvalidDealId,
        constraint = ax.status == AxStatus::Active @ ErrorCode::AxNotActive
    )]
    pub ax: Account<'info, AxSwap>,

    /// CHECK: token program (system program for SOL)
    pub token_program: UncheckedAccount<'info>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn fund_ax_handler<'info>(ctx: Context<'info, FundAx<'info>>, deal_id: u64, leg: u8) -> Result<()> {
    require_ax_active(&ctx.accounts.ax)?;
    require!(leg == 0 || leg == 1, ErrorCode::AxInvalidLeg);
    let now = Clock::get()?.unix_timestamp;
    // Expiry does not block funding; clock starts when both legs are funded.

    let (expected_funder, asset_type, mint_key, amount, decimals, token_program_key, already, leg_fee) =
        if leg == 0 {
            (
                ctx.accounts.ax.user_a,
                ctx.accounts.ax.asset_type_a,
                ctx.accounts.ax.mint_a,
                ctx.accounts.ax.amount_a,
                ctx.accounts.ax.decimals_a,
                ctx.accounts.ax.token_program_a,
                ctx.accounts.ax.funded_a,
                ctx.accounts.ax.settlement_fee_a,
            )
        } else {
            (
                ctx.accounts.ax.user_b,
                ctx.accounts.ax.asset_type_b,
                ctx.accounts.ax.mint_b,
                ctx.accounts.ax.amount_b,
                ctx.accounts.ax.decimals_b,
                ctx.accounts.ax.token_program_b,
                ctx.accounts.ax.funded_b,
                ctx.accounts.ax.settlement_fee_b,
            )
        };

    require!(!already, ErrorCode::AxLegAlreadyFunded);
    require_keys_eq!(ctx.accounts.funder.key(), expected_funder, ErrorCode::AxInvalidParty);

    if asset_type.is_cnft() {
        return err!(ErrorCode::CnftRequiresBubblegum);
    }

    let mut lock_amount = amount;
    let mut sol_fee = 0u64;
    if leg_fee > 0 {
        if asset_type.is_nft_family() {
            // Settlement (0.5%) + refund reserve (0.25%) in SOL, each obligation ≤ 10 SOL.
            let refund_reserve = leg_fee / 2;
            sol_fee = leg_fee.checked_add(refund_reserve).ok_or(ErrorCode::MathOverflow)?;
        } else if asset_type.is_fungible() {
            if ctx.accounts.ax.fee_payer == FeePayer::Funder {
                // Lock principal + settlement; admin refund takes settlement/2 from locked.
                lock_amount = amount.checked_add(leg_fee).ok_or(ErrorCode::MathOverflow)?;
            }
            // Receiver: lock principal only; release carves settlement; admin refund takes
            // settlement/2 from principal (0.25% of amount when settlement is 0.5%).
        }
    }

    if asset_type.is_native_sol() {
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                system_program::Transfer {
                    from: ctx.accounts.funder.to_account_info(),
                    to: ctx.accounts.ax.to_account_info(),
                },
            ),
            lock_amount,
        )?;
    } else if asset_type.uses_token_account() {
        require_keys_eq!(ctx.accounts.mint.key(), mint_key, ErrorCode::InvalidTokenMint);
        require_keys_eq!(
            ctx.accounts.token_program.key(),
            token_program_key,
            ErrorCode::InvalidTokenProgram
        );
        if asset_type.is_nft_family() {
            // decimals == 0 && supply == 1 (blocks fungible tokens labelled as NFT).
            require_nft_mint_shape(&ctx.accounts.mint.to_account_info())?;
        }
        let expected_ata = get_associated_token_address_with_program_id(
            &ctx.accounts.ax.key(),
            &mint_key,
            &token_program_key,
        );
        require_keys_eq!(
            ctx.accounts.ax_token_account.key(),
            expected_ata,
            ErrorCode::InvalidEscrowTokenAccount
        );

        create_idempotent(CpiContext::new(
            ctx.accounts.associated_token_program.key(),
            CreateAta {
                payer: ctx.accounts.funder.to_account_info(),
                associated_token: ctx.accounts.ax_token_account.to_account_info(),
                authority: ctx.accounts.ax.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                system_program: ctx.accounts.system_program.to_account_info(),
                token_program: ctx.accounts.token_program.to_account_info(),
            },
        ))?;

        if pnft::is_pnft(asset_type) {
            pnft::require_pnft_remaining_if_needed(asset_type, ctx.remaining_accounts)?;
            let pnft_accounts = &ctx.remaining_accounts[..pnft::PNFT_REMAINING_LEN];
            pnft::transfer_pnft(
                lock_amount,
                true,
                &[],
                ctx.accounts.funder_token_account.to_account_info(),
                ctx.accounts.mint.to_account_info(),
                ctx.accounts.ax_token_account.to_account_info(),
                ctx.accounts.ax.to_account_info(),
                ctx.accounts.funder.to_account_info(),
                ctx.accounts.funder.to_account_info(),
                ctx.accounts.system_program.to_account_info(),
                ctx.accounts.token_program.to_account_info(),
                ctx.accounts.associated_token_program.to_account_info(),
                pnft_accounts,
            )?;
        } else {
            token_interface::transfer_checked(
                CpiContext::new(ctx.accounts.token_program.key(),
                    TransferChecked {
                        from: ctx.accounts.funder_token_account.to_account_info(),
                        mint: ctx.accounts.mint.to_account_info(),
                        to: ctx.accounts.ax_token_account.to_account_info(),
                        authority: ctx.accounts.funder.to_account_info(),
                    },
                ),
                lock_amount,
                decimals,
            )?;
        }
    } else {
        return err!(ErrorCode::UnsupportedAssetTypeForPath);
    }

    if sol_fee > 0 {
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                system_program::Transfer {
                    from: ctx.accounts.funder.to_account_info(),
                    to: ctx.accounts.ax.to_account_info(),
                },
            ),
            sol_fee,
        )?;
    }

    if leg == 0 {
        ctx.accounts.ax.funded_a = true;
        ctx.accounts.ax.locked_a = lock_amount;
        ctx.accounts.ax.sol_fee_locked_a = sol_fee;
    } else {
        ctx.accounts.ax.funded_b = true;
        ctx.accounts.ax.locked_b = lock_amount;
        ctx.accounts.ax.sol_fee_locked_b = sol_fee;
    }
    msg!("Ax leg {} funded lock={} sol_fee={}", leg, lock_amount, sol_fee);
    let _ = deal_id;
    if ctx.accounts.ax.funded_a && ctx.accounts.ax.funded_b && ctx.accounts.ax.both_funded_at == 0 {
        ctx.accounts.ax.both_funded_at = now;
    }

    Ok(())
}

