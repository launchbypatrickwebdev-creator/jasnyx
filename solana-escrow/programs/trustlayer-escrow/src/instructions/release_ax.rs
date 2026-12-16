use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::{
        create_idempotent, get_associated_token_address_with_program_id, AssociatedToken,
        Create as CreateAta,
    },
    token_interface::{self, CloseAccount, TransferChecked},
};

use crate::constants::*;
use crate::error::ErrorCode;
use crate::instructions::ax_helpers::{
    require_ax_active, require_leg_accounts, require_release_time, signer_may_release,
};
use crate::instructions::pnft;
use crate::state::{AssetType, AxStatus, AxSwap, FeePayer};

/// Atomic release. For SOL legs, pass Ax PDA in mint/vault slots.
#[derive(Accounts)]
#[instruction(deal_id: u64)]
pub struct ReleaseAx<'info> {
    #[account(mut)]
    pub signer: Signer<'info>,

    /// CHECK: party A; constrained to ax.user_a
    #[account(mut)]
    pub user_a: UncheckedAccount<'info>,
    /// CHECK: party B; constrained to ax.user_b
    #[account(mut)]
    pub user_b: UncheckedAccount<'info>,

    /// CHECK: receives asset B on release; constrained to ax.user_a_settlement_destination
    #[account(mut)]
    pub user_a_settlement_destination: UncheckedAccount<'info>,
    /// CHECK: receives asset A on release; constrained to ax.user_b_settlement_destination
    #[account(mut)]
    pub user_b_settlement_destination: UncheckedAccount<'info>,

    /// CHECK: TrustLayer fee wallet; address constrained to TRUSTLAYER_FEE_RECEIVER
    #[account(mut, address = TRUSTLAYER_FEE_RECEIVER @ ErrorCode::InvalidFeeReceiver)]
    pub fee_receiver: UncheckedAccount<'info>,

    /// CHECK: mint for leg A; pass Ax PDA pubkey when leg A is NativeSol
    pub mint_a: UncheckedAccount<'info>,
    /// CHECK: mint for leg B; pass Ax PDA pubkey when leg B is NativeSol
    pub mint_b: UncheckedAccount<'info>,

    /// CHECK: vault ATA for leg A, or Ax PDA when leg A is NativeSol
    #[account(mut)]
    pub ax_token_a: UncheckedAccount<'info>,
    /// CHECK: vault ATA for leg B, or Ax PDA when leg B is NativeSol
    #[account(mut)]
    pub ax_token_b: UncheckedAccount<'info>,

    /// CHECK: ATA (or SOL wallet) that receives asset A for user_b settlement dest
    #[account(mut)]
    pub dest_b_token_a: UncheckedAccount<'info>,
    /// CHECK: ATA (or SOL wallet) that receives asset B for user_a settlement dest
    #[account(mut)]
    pub dest_a_token_b: UncheckedAccount<'info>,
    /// CHECK: fee ATA for fee mint, or fee_receiver pubkey when fee is paid in SOL
    #[account(mut)]
    pub fee_token: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [AX_SEED, deal_id.to_le_bytes().as_ref(), ax.user_a.as_ref(), ax.user_b.as_ref()],
        bump = ax.bump,
        close = user_a,
        constraint = ax.deal_id == deal_id @ ErrorCode::InvalidDealId,
        constraint = ax.user_a == user_a.key() @ ErrorCode::AxInvalidParty,
        constraint = ax.user_b == user_b.key() @ ErrorCode::AxInvalidParty,
        constraint = ax.user_a_settlement_destination == user_a_settlement_destination.key() @ ErrorCode::AxInvalidParty,
        constraint = ax.user_b_settlement_destination == user_b_settlement_destination.key() @ ErrorCode::AxInvalidParty,
        constraint = (ax.status == AxStatus::Active || ax.status == AxStatus::Disputed) @ ErrorCode::AxNotActive
    )]
    pub ax: Account<'info, AxSwap>,

    /// CHECK: token program for leg A, or system program when leg A is NativeSol
    pub token_program_a: UncheckedAccount<'info>,
    /// CHECK: token program for leg B, or system program when leg B is NativeSol
    pub token_program_b: UncheckedAccount<'info>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

/// Party/authority release respects both the expiry and earliest-settlement gates.
pub fn release_ax_handler<'info>(ctx: Context<'info, ReleaseAx<'info>>, deal_id: u64) -> Result<()> {
    release_ax_handler_inner(ctx, deal_id, false)
}

/// Admin dispute resolution is an explicit on-chain path. It is authorized only for the
/// configured TrustLayer admin and deliberately bypasses party timing gates, while retaining
/// Active-state, full-funding, account-binding, and transfer-safety checks below.
pub fn admin_release_ax_handler<'info>(ctx: Context<'info, ReleaseAx<'info>>, deal_id: u64) -> Result<()> {
    require_keys_eq!(ctx.accounts.signer.key(), TRUSTLAYER_ADMIN, ErrorCode::UnauthorizedAdmin);
    release_ax_handler_inner(ctx, deal_id, true)
}

fn release_ax_handler_inner<'info>(
    ctx: Context<'info, ReleaseAx<'info>>,
    deal_id: u64,
    admin_resolution: bool,
) -> Result<()> {
    if admin_resolution {
        require!(ctx.accounts.ax.status == AxStatus::Disputed, ErrorCode::AxNotDisputed);
    } else {
        require_ax_active(&ctx.accounts.ax)?;
    }
    // Admin resolution requires a dispute and bypasses both timing gates.
    if !admin_resolution {
        signer_may_release(&ctx.accounts.ax, ctx.accounts.signer.key())?;
        let now = Clock::get()?.unix_timestamp;
        require_release_time(&ctx.accounts.ax, now)?;
    }

    require!(
        ctx.accounts.ax.funded_a && ctx.accounts.ax.funded_b,
        ErrorCode::AxLegsNotFullyFunded
    );

    if ctx.accounts.ax.asset_type_a.is_cnft() || ctx.accounts.ax.asset_type_b.is_cnft() {
        return err!(ErrorCode::CnftRequiresBubblegum);
    }

    // Bind every token leg's mint / token program / vault to what this Ax PDA recorded and owns.
    // (Previously a caller could pass a decoy vault or a different token program.)
    {
        let ax_key = ctx.accounts.ax.key();
        require_leg_accounts(
            ctx.accounts.ax.asset_type_a,
            &ax_key,
            &ctx.accounts.ax.mint_a,
            &ctx.accounts.ax.token_program_a,
            &ctx.accounts.mint_a.to_account_info(),
            &ctx.accounts.token_program_a.to_account_info(),
            &ctx.accounts.ax_token_a.to_account_info(),
        )?;
        require_leg_accounts(
            ctx.accounts.ax.asset_type_b,
            &ax_key,
            &ctx.accounts.ax.mint_b,
            &ctx.accounts.ax.token_program_b,
            &ctx.accounts.mint_b.to_account_info(),
            &ctx.accounts.token_program_b.to_account_info(),
            &ctx.accounts.ax_token_b.to_account_info(),
        )?;
    }

    let amount_a = ctx.accounts.ax.amount_a;
    let amount_b = ctx.accounts.ax.amount_b;
    let fee_a = ctx.accounts.ax.settlement_fee_a;
    let fee_b = ctx.accounts.ax.settlement_fee_b;
    let fee_payer = ctx.accounts.ax.fee_payer;

    let expected_lock_a = if ctx.accounts.ax.asset_type_a.is_nft_family() {
        amount_a
    } else if fee_a > 0 && fee_payer == FeePayer::Funder {
        amount_a.checked_add(fee_a).ok_or(ErrorCode::MathOverflow)?
    } else {
        amount_a
    };
    let expected_lock_b = if ctx.accounts.ax.asset_type_b.is_nft_family() {
        amount_b
    } else if fee_b > 0 && fee_payer == FeePayer::Funder {
        amount_b.checked_add(fee_b).ok_or(ErrorCode::MathOverflow)?
    } else {
        amount_b
    };
    require!(
        ctx.accounts.ax.locked_a == expected_lock_a && ctx.accounts.ax.locked_b == expected_lock_b,
        ErrorCode::InsufficientEscrowBalance
    );
    let expect_sol_a = if ctx.accounts.ax.asset_type_a.is_nft_family() { fee_a.checked_add(ctx.accounts.ax.settlement_fee_a / 2).ok_or(ErrorCode::MathOverflow)? } else { 0 };
    let expect_sol_b = if ctx.accounts.ax.asset_type_b.is_nft_family() { fee_b.checked_add(ctx.accounts.ax.settlement_fee_b / 2).ok_or(ErrorCode::MathOverflow)? } else { 0 };
    require!(
        ctx.accounts.ax.sol_fee_locked_a == expect_sol_a && ctx.accounts.ax.sol_fee_locked_b == expect_sol_b,
        ErrorCode::InsufficientEscrowBalance
    );
    // Receiver mode (fungible/SOL fee leg only): counterparty gets principal minus that leg's fee.
    let pay_a = if fee_payer == FeePayer::Receiver && fee_a > 0 && !ctx.accounts.ax.asset_type_a.is_nft_family() {
        amount_a.checked_sub(fee_a).ok_or(ErrorCode::MathOverflow)?
    } else {
        amount_a
    };
    let pay_b = if fee_payer == FeePayer::Receiver && fee_b > 0 && !ctx.accounts.ax.asset_type_b.is_nft_family() {
        amount_b.checked_sub(fee_b).ok_or(ErrorCode::MathOverflow)?
    } else {
        amount_b
    };

    let deal_bytes = deal_id.to_le_bytes();
    let bump = ctx.accounts.ax.bump;
    let user_a_key = ctx.accounts.ax.user_a;
    let user_b_key = ctx.accounts.ax.user_b;
    let seeds: &[&[u8]] = &[
        AX_SEED,
        deal_bytes.as_ref(),
        user_a_key.as_ref(),
        user_b_key.as_ref(),
        &[bump],
    ];

    // Remaining-account convention: A gets [0..8) when pNFT; B gets the
    // next block if A is pNFT, otherwise B starts at [0..8).
    let a_is_pnft = pnft::is_pnft(ctx.accounts.ax.asset_type_a);
    let b_is_pnft = pnft::is_pnft(ctx.accounts.ax.asset_type_b);
    let mut next_pnft_offset = 0usize;
    let a_remaining: &[AccountInfo<'_>] = if a_is_pnft {
        require!(ctx.remaining_accounts.len() >= pnft::PNFT_REMAINING_LEN, ErrorCode::PnftRequiresAuthAccounts);
        let block = &ctx.remaining_accounts[0..pnft::PNFT_REMAINING_LEN];
        pnft::require_pnft_remaining_if_needed(ctx.accounts.ax.asset_type_a, block)?;
        next_pnft_offset = pnft::PNFT_REMAINING_LEN;
        block
    } else {
        &[]
    };
    let b_remaining: &[AccountInfo<'_>] = if b_is_pnft {
        let end = next_pnft_offset + pnft::PNFT_REMAINING_LEN;
        require!(ctx.remaining_accounts.len() >= end, ErrorCode::PnftRequiresAuthAccounts);
        let block = &ctx.remaining_accounts[next_pnft_offset..end];
        pnft::require_pnft_remaining_if_needed(ctx.accounts.ax.asset_type_b, block)?;
        block
    } else {
        &[]
    };

    // Native-SOL lamport moves are DEFERRED until every token CPI has finished.
    // Moving lamports by hand and then CPI-ing (ATA create / transfer_checked / close_account)
    // makes the runtime see unbalanced balances ("sum of account balances before and after
    // instruction do not match"). Collect credits here, apply them once at the end.
    let mut pending: Vec<(AccountInfo<'info>, u64)> = Vec::new();

    // Asset A → user_b settlement
    pay_one_leg(
        ctx.accounts.ax.asset_type_a,
        ctx.accounts.ax.mint_a,
        ctx.accounts.ax.decimals_a,
        ctx.accounts.ax.token_program_a,
        pay_a,
        seeds,
        ctx.accounts.ax.to_account_info(),
        ctx.accounts.user_b_settlement_destination.to_account_info(),
        ctx.accounts.dest_b_token_a.to_account_info(),
        ctx.accounts.ax_token_a.to_account_info(),
        ctx.accounts.mint_a.to_account_info(),
        ctx.accounts.token_program_a.to_account_info(),
        ctx.accounts.signer.to_account_info(),
        ctx.accounts.associated_token_program.to_account_info(),
        ctx.accounts.system_program.to_account_info(),
        a_remaining,
        &mut pending,
    )?;

    // Asset B → user_a settlement
    pay_one_leg(
        ctx.accounts.ax.asset_type_b,
        ctx.accounts.ax.mint_b,
        ctx.accounts.ax.decimals_b,
        ctx.accounts.ax.token_program_b,
        pay_b,
        seeds,
        ctx.accounts.ax.to_account_info(),
        ctx.accounts.user_a_settlement_destination.to_account_info(),
        ctx.accounts.dest_a_token_b.to_account_info(),
        ctx.accounts.ax_token_b.to_account_info(),
        ctx.accounts.mint_b.to_account_info(),
        ctx.accounts.token_program_b.to_account_info(),
        ctx.accounts.signer.to_account_info(),
        ctx.accounts.associated_token_program.to_account_info(),
        ctx.accounts.system_program.to_account_info(),
        b_remaining,
        &mut pending,
    )?;

    if fee_a > 0 {
        let (atype, mint, dec, tp, vault) = if ctx.accounts.ax.asset_type_a.is_nft_family() {
            (AssetType::NativeSol, Pubkey::default(), 9u8, Pubkey::default(), ctx.accounts.ax.to_account_info())
        } else {
            (ctx.accounts.ax.asset_type_a, ctx.accounts.ax.mint_a, ctx.accounts.ax.decimals_a, ctx.accounts.ax.token_program_a, ctx.accounts.ax_token_a.to_account_info())
        };
        take_fee_one(
            atype, mint, dec, tp, fee_a, seeds,
            ctx.accounts.ax.to_account_info(),
            ctx.accounts.fee_receiver.to_account_info(),
            ctx.accounts.fee_token.to_account_info(),
            vault,
            ctx.accounts.mint_a.to_account_info(),
            ctx.accounts.token_program_a.to_account_info(),
            ctx.accounts.signer.to_account_info(),
            ctx.accounts.associated_token_program.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            &mut pending,
        )?;
    }
    // SPL <-> SPL with a fee on both legs: `fee_token` is leg A's mint ATA, leg B's fee ATA
    // is remaining_accounts[0] (SPL legs never use the pNFT remaining block). Otherwise unchanged.
    let dual_spl_fee = fee_a > 0
        && fee_b > 0
        && ctx.accounts.ax.asset_type_a == AssetType::Spl
        && ctx.accounts.ax.asset_type_b == AssetType::Spl;
    let fee_token_b: AccountInfo<'info> = if dual_spl_fee {
        require!(!ctx.remaining_accounts.is_empty(), ErrorCode::InvalidTokenAccount);
        ctx.remaining_accounts[0].clone()
    } else {
        ctx.accounts.fee_token.to_account_info()
    };
    if fee_b > 0 {
        let (atype, mint, dec, tp, vault) = if ctx.accounts.ax.asset_type_b.is_nft_family() {
            (AssetType::NativeSol, Pubkey::default(), 9u8, Pubkey::default(), ctx.accounts.ax.to_account_info())
        } else {
            (ctx.accounts.ax.asset_type_b, ctx.accounts.ax.mint_b, ctx.accounts.ax.decimals_b, ctx.accounts.ax.token_program_b, ctx.accounts.ax_token_b.to_account_info())
        };
        take_fee_one(
            atype, mint, dec, tp, fee_b, seeds,
            ctx.accounts.ax.to_account_info(),
            ctx.accounts.fee_receiver.to_account_info(),
            fee_token_b,
            vault,
            ctx.accounts.mint_b.to_account_info(),
            ctx.accounts.token_program_b.to_account_info(),
            ctx.accounts.signer.to_account_info(),
            ctx.accounts.associated_token_program.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            &mut pending,
        )?;
    }

    // Return NFT/pNFT refund reserves to the party who funded that leg. Settlement fees
    // have already been transferred to the fee receiver above.
    if ctx.accounts.ax.asset_type_a.is_nft_family() && ctx.accounts.ax.settlement_fee_a / 2 > 0 {
        let reserve = ctx.accounts.ax.settlement_fee_a / 2;
        pending.push((ctx.accounts.user_a.to_account_info(), reserve));
        ctx.accounts.ax.sol_fee_locked_a = 0;
    }
    if ctx.accounts.ax.asset_type_b.is_nft_family() && ctx.accounts.ax.settlement_fee_b / 2 > 0 {
        let reserve = ctx.accounts.ax.settlement_fee_b / 2;
        pending.push((ctx.accounts.user_b.to_account_info(), reserve));
        ctx.accounts.ax.sol_fee_locked_b = 0;
    }

    // Vault ATA rent → funder of that leg (user_a / user_b), not the signer/admin.
    close_vault_if_token(
        ctx.accounts.ax.asset_type_a,
        seeds,
        ctx.accounts.ax.to_account_info(),
        ctx.accounts.ax_token_a.to_account_info(),
        ctx.accounts.token_program_a.to_account_info(),
        ctx.accounts.user_a.to_account_info(),
    )?;
    close_vault_if_token(
        ctx.accounts.ax.asset_type_b,
        seeds,
        ctx.accounts.ax.to_account_info(),
        ctx.accounts.ax_token_b.to_account_info(),
        ctx.accounts.token_program_b.to_account_info(),
        ctx.accounts.user_b.to_account_info(),
    )?;

    // All CPIs are done: now apply the deferred native-SOL lamport moves out of the Ax PDA.
    {
        let ax_ai = ctx.accounts.ax.to_account_info();
        for (dest, amt) in pending.iter() {
            if *amt == 0 {
                continue;
            }
            let mut ax_lamports = ax_ai.try_borrow_mut_lamports()?;
            **ax_lamports = (**ax_lamports).checked_sub(*amt).ok_or(ErrorCode::MathOverflow)?;
            drop(ax_lamports);
            let mut d = dest.try_borrow_mut_lamports()?;
            **d = (**d).checked_add(*amt).ok_or(ErrorCode::MathOverflow)?;
        }
    }

    ctx.accounts.ax.status = AxStatus::Released;
    msg!("Ax released pay_a={} pay_b={} fee_a={} fee_b={}", pay_a, pay_b, fee_a, fee_b);
    Ok(())
}

fn pay_one_leg<'info>(
    asset_type: AssetType,
    mint: Pubkey,
    decimals: u8,
    token_program: Pubkey,
    amount: u64,
    seeds: &[&[u8]],
    ax_info: AccountInfo<'info>,
    dest_owner: AccountInfo<'info>,
    dest_token: AccountInfo<'info>,
    vault: AccountInfo<'info>,
    mint_ai: AccountInfo<'info>,
    token_prog: AccountInfo<'info>,
    payer: AccountInfo<'info>,
    ata_program: AccountInfo<'info>,
    system_program: AccountInfo<'info>,
    remaining: &[AccountInfo<'info>],
    pending: &mut Vec<(AccountInfo<'info>, u64)>,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }

    if asset_type.is_native_sol() {
        let _ = &ax_info;
        pending.push((dest_owner, amount));
        return Ok(());
    }

    if asset_type.uses_token_account() {
        require_keys_eq!(mint_ai.key(), mint, ErrorCode::InvalidTokenMint);
        require_keys_eq!(token_prog.key(), token_program, ErrorCode::InvalidTokenProgram);

        let expected_dest_ata =
            get_associated_token_address_with_program_id(&dest_owner.key(), &mint, &token_program);
        require_keys_eq!(dest_token.key(), expected_dest_ata, ErrorCode::InvalidTokenAccount);

        create_idempotent(CpiContext::new(
            ata_program.key(),
            CreateAta {
                payer: payer.clone(),
                associated_token: dest_token.clone(),
                authority: dest_owner.clone(),
                mint: mint_ai.clone(),
                system_program: system_program.clone(),
                token_program: token_prog.clone(),
            },
        ))?;

        if pnft::is_pnft(asset_type) {
            pnft::require_pnft_remaining_if_needed(asset_type, remaining)?;
            pnft::transfer_pnft(
                amount,
                false,
                &[seeds],
                vault.clone(),
                mint_ai.clone(),
                dest_token.clone(),
                dest_owner.clone(),
                ax_info.clone(),
                payer.clone(),
                system_program.clone(),
                token_prog.clone(),
                ata_program.clone(),
                remaining,
            )?;
        } else {
            token_interface::transfer_checked(
                CpiContext::new_with_signer(
                    token_prog.key(),
                    TransferChecked {
                        from: vault,
                        mint: mint_ai,
                        to: dest_token,
                        authority: ax_info,
                    },
                    &[seeds],
                ),
                amount,
                decimals,
            )?;
        }
        return Ok(());
    }

    err!(ErrorCode::UnsupportedAssetTypeForPath)
}

fn take_fee_one<'info>(
    asset_type: AssetType,
    mint: Pubkey,
    decimals: u8,
    token_program: Pubkey,
    fee: u64,
    seeds: &[&[u8]],
    ax_info: AccountInfo<'info>,
    fee_receiver: AccountInfo<'info>,
    fee_token: AccountInfo<'info>,
    vault: AccountInfo<'info>,
    mint_ai: AccountInfo<'info>,
    token_prog: AccountInfo<'info>,
    payer: AccountInfo<'info>,
    ata_program: AccountInfo<'info>,
    system_program: AccountInfo<'info>,
    pending: &mut Vec<(AccountInfo<'info>, u64)>,
) -> Result<()> {
    if asset_type.is_native_sol() {
        let _ = &ax_info;
        pending.push((fee_receiver, fee));
        return Ok(());
    }
    if asset_type.uses_token_account() {
        let expected_fee_ata =
            get_associated_token_address_with_program_id(&fee_receiver.key(), &mint, &token_program);
        require_keys_eq!(fee_token.key(), expected_fee_ata, ErrorCode::InvalidTokenAccount);

        create_idempotent(CpiContext::new(
            ata_program.key(),
            CreateAta {
                payer: payer.clone(),
                associated_token: fee_token.clone(),
                authority: fee_receiver.clone(),
                mint: mint_ai.clone(),
                system_program: system_program.clone(),
                token_program: token_prog.clone(),
            },
        ))?;

        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                token_prog.key(),
                TransferChecked {
                    from: vault,
                    mint: mint_ai,
                    to: fee_token,
                    authority: ax_info,
                },
                &[seeds],
            ),
            fee,
            decimals,
        )?;
        return Ok(());
    }
    err!(ErrorCode::FeeFromNftNotAllowed)
}

fn close_vault_if_token<'info>(
    asset_type: AssetType,
    seeds: &[&[u8]],
    ax_info: AccountInfo<'info>,
    vault: AccountInfo<'info>,
    token_prog: AccountInfo<'info>,
    destination: AccountInfo<'info>,
) -> Result<()> {
    if !asset_type.uses_token_account() {
        return Ok(());
    }
    token_interface::close_account(CpiContext::new_with_signer(
        token_prog.key(),
        CloseAccount {
            account: vault,
            destination,
            authority: ax_info,
        },
        &[seeds],
    ))?;
    Ok(())
}
