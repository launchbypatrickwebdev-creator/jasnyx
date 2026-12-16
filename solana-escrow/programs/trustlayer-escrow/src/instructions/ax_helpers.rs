use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::{
        create_idempotent, get_associated_token_address_with_program_id, Create as CreateAta,
    },
    token_interface::{self, CloseAccount, TransferChecked},
};

use crate::constants::TRUSTLAYER_ADMIN;
use crate::error::ErrorCode;
use crate::instructions::pnft;
use crate::state::{AssetType, AxReleaseMode, AxStatus, AxSwap};

pub fn require_ax_active(ax: &AxSwap) -> Result<()> {
    require!(ax.status == AxStatus::Active, ErrorCode::AxNotActive);
    Ok(())
}

pub fn require_ax_disputed(ax: &AxSwap) -> Result<()> {
    require!(ax.status == AxStatus::Disputed, ErrorCode::AxNotDisputed);
    Ok(())
}

pub fn signer_may_release(ax: &AxSwap, signer: Pubkey) -> Result<()> {
    if signer == TRUSTLAYER_ADMIN {
        return Ok(());
    }
    match ax.release_mode {
        AxReleaseMode::Parties => {
            require!(
                signer == ax.user_a || signer == ax.user_b,
                ErrorCode::AxUnauthorizedRelease
            );
        }
        AxReleaseMode::Authority => {
            require!(signer == ax.release_authority, ErrorCode::AxUnauthorizedRelease);
        }
        AxReleaseMode::AuthorityOrParties => {
            require!(
                signer == ax.release_authority || signer == ax.user_a || signer == ax.user_b,
                ErrorCode::AxUnauthorizedRelease
            );
        }
    }
    Ok(())
}

/// Funded cancel uses the same settle authority rules as release
/// (admin always; else Parties / Authority / AuthorityOrParties).
pub fn signer_may_cancel(ax: &AxSwap, signer: Pubkey) -> Result<()> {
    if signer == TRUSTLAYER_ADMIN {
        return Ok(());
    }
    match ax.release_mode {
        AxReleaseMode::Parties => {
            require!(
                signer == ax.user_a || signer == ax.user_b,
                ErrorCode::AxUnauthorizedCancel
            );
        }
        AxReleaseMode::Authority => {
            require!(
                signer == ax.release_authority,
                ErrorCode::AxUnauthorizedCancel
            );
        }
        AxReleaseMode::AuthorityOrParties => {
            require!(
                signer == ax.release_authority || signer == ax.user_a || signer == ax.user_b,
                ErrorCode::AxUnauthorizedCancel
            );
        }
    }
    Ok(())
}

pub fn require_release_time(ax: &AxSwap, now: i64) -> Result<()> {
    // Expiry clock starts when both legs are funded.
    require!(ax.both_funded_at > 0, ErrorCode::AxLegsNotFullyFunded);
    let effective_expiry = ax
        .both_funded_at
        .checked_add(ax.expiry_duration_seconds)
        .ok_or(ErrorCode::MathOverflow)?;
    require!(now < effective_expiry, ErrorCode::AxExpired);
    // earliest_settlement_timestamp kept as metadata only this wave.
    Ok(())
}

/// For a token-account leg (SPL / NFT / pNFT): the mint, token program and vault passed by the
/// caller must be exactly what this Ax PDA recorded / owns (vault = canonical ATA of the Ax PDA).
/// Native SOL legs hold lamports on the Ax PDA, so there is nothing to bind.
pub fn require_leg_accounts(
    asset_type: AssetType,
    ax_key: &Pubkey,
    mint_key: &Pubkey,
    token_program_key: &Pubkey,
    mint_ai: &AccountInfo,
    token_prog_ai: &AccountInfo,
    vault_ai: &AccountInfo,
) -> Result<()> {
    if !asset_type.uses_token_account() {
        return Ok(());
    }
    require_keys_eq!(mint_ai.key(), *mint_key, ErrorCode::InvalidTokenMint);
    require_keys_eq!(token_prog_ai.key(), *token_program_key, ErrorCode::InvalidTokenProgram);
    let expected_vault =
        get_associated_token_address_with_program_id(ax_key, mint_key, token_program_key);
    require_keys_eq!(vault_ai.key(), expected_vault, ErrorCode::InvalidEscrowTokenAccount);
    Ok(())
}

/// Slice one pNFT remaining-accounts block (PNFT_REMAINING_LEN accounts) starting at `offset`.
/// Convention (unchanged): the block for leg A comes first when A is a pNFT, then leg B's block.
pub fn pnft_block<'a, 'info>(
    remaining: &'a [AccountInfo<'info>],
    offset: usize,
) -> Result<&'a [AccountInfo<'info>]> {
    let end = offset
        .checked_add(pnft::PNFT_REMAINING_LEN)
        .ok_or(ErrorCode::MathOverflow)?;
    require!(remaining.len() >= end, ErrorCode::PnftRequiresAuthAccounts);
    let block = &remaining[offset..end];
    pnft::require_pnft_remaining_if_needed(AssetType::Pnft, block)?;
    Ok(block)
}

/// Return one funded leg to its owner (used by `cancel_ax` and `admin_resolve_refund_ax`).
///
/// - Destination for token legs MUST be the owner's canonical ATA (created idempotently, paid by
///   `payer`), so whoever signs can never redirect a refund.
/// - Mint / token program / vault are bound to the Ax PDA's recorded values.
/// - `refund_fee_bps == 0` -> no fee (cancel). Otherwise a fee is taken only from fungible / SOL
///   legs; `fee_accounts` = (fee_receiver wallet, fee token account or the same wallet for SOL).
/// - pNFT legs go through Token Metadata TransferV1; vault closure is mandatory and any failure
///   aborts the whole transaction atomically.
#[allow(clippy::too_many_arguments)]
/// Apply deferred native-SOL credits from the Ax PDA after all token CPIs complete.
/// Prevents "sum of account balances before and after instruction do not match".
pub fn apply_pending_sol_from_ax<'info>(
    ax_info: &AccountInfo<'info>,
    pending: &[(AccountInfo<'info>, u64)],
) -> Result<()> {
    for (dest, amt) in pending.iter() {
        if *amt == 0 {
            continue;
        }
        let mut ax_lamports = ax_info.try_borrow_mut_lamports()?;
        **ax_lamports = (**ax_lamports)
            .checked_sub(*amt)
            .ok_or(ErrorCode::MathOverflow)?;
        drop(ax_lamports);
        let mut d = dest.try_borrow_mut_lamports()?;
        **d = (**d).checked_add(*amt).ok_or(ErrorCode::MathOverflow)?;
    }
    Ok(())
}

pub fn refund_leg<'info>(
    asset_type: AssetType,
    mint_key: Pubkey,
    token_program_key: Pubkey,
    decimals: u8,
    locked: u64,
    refund_fee_amount: u64,
    seeds: &[&[u8]],
    ax_info: &AccountInfo<'info>,
    owner: &AccountInfo<'info>,
    owner_token: &AccountInfo<'info>,
    vault: &AccountInfo<'info>,
    mint_ai: &AccountInfo<'info>,
    token_prog: &AccountInfo<'info>,
    fee_accounts: Option<(&AccountInfo<'info>, &AccountInfo<'info>)>,
    payer: &AccountInfo<'info>,
    ata_program: &AccountInfo<'info>,
    system_program: &AccountInfo<'info>,
    pnft_remaining: &[AccountInfo<'info>],
    pending: &mut Vec<(AccountInfo<'info>, u64)>,
) -> Result<()> {
    if locked == 0 {
        return Ok(());
    }

    let refund_fee: u64 = if asset_type.is_fungible() { refund_fee_amount } else { 0 };
    require!(refund_fee <= locked, ErrorCode::InsufficientFeeFunds);
    let net = locked.checked_sub(refund_fee).ok_or(ErrorCode::MathOverflow)?;

    // ---- native SOL: DEFER until after token CPIs (caller must apply_pending_sol_from_ax) ----
    if asset_type.is_native_sol() {
        let _ = &ax_info;
        if net > 0 {
            pending.push((owner.clone(), net));
        }
        if refund_fee > 0 {
            let (fee_receiver, _) = fee_accounts.ok_or(ErrorCode::InvalidFeeReceiver)?;
            pending.push((fee_receiver.clone(), refund_fee));
        }
        return Ok(());
    }

    // ---- token-account legs ----
    require!(asset_type.uses_token_account(), ErrorCode::UnsupportedAssetTypeForPath);
    require_keys_eq!(mint_ai.key(), mint_key, ErrorCode::InvalidTokenMint);
    require_keys_eq!(token_prog.key(), token_program_key, ErrorCode::InvalidTokenProgram);
    let expected_vault =
        get_associated_token_address_with_program_id(&ax_info.key(), &mint_key, &token_program_key);
    require_keys_eq!(vault.key(), expected_vault, ErrorCode::InvalidEscrowTokenAccount);
    let expected_dest =
        get_associated_token_address_with_program_id(&owner.key(), &mint_key, &token_program_key);
    require_keys_eq!(owner_token.key(), expected_dest, ErrorCode::InvalidTokenAccount);

    create_idempotent(CpiContext::new(
        ata_program.key(),
        CreateAta {
            payer: payer.clone(),
            associated_token: owner_token.clone(),
            authority: owner.clone(),
            mint: mint_ai.clone(),
            system_program: system_program.clone(),
            token_program: token_prog.clone(),
        },
    ))?;

    let is_pnft = pnft::is_pnft(asset_type);
    if is_pnft {
        pnft::require_pnft_remaining_if_needed(asset_type, pnft_remaining)?;
        pnft::transfer_pnft(
            locked,
            false,
            &[seeds],
            vault.clone(),
            mint_ai.clone(),
            owner_token.clone(),
            owner.clone(),
            ax_info.clone(),
            payer.clone(),
            system_program.clone(),
            token_prog.clone(),
            ata_program.clone(),
            pnft_remaining,
        )?;
    } else {
        if net > 0 {
            token_interface::transfer_checked(
                CpiContext::new_with_signer(
                    token_prog.key(),
                    TransferChecked {
                        from: vault.clone(),
                        mint: mint_ai.clone(),
                        to: owner_token.clone(),
                        authority: ax_info.clone(),
                    },
                    &[seeds],
                ),
                net,
                decimals,
            )?;
        }
        if refund_fee > 0 {
            let (fee_receiver, fee_token) = fee_accounts.ok_or(ErrorCode::InvalidFeeReceiver)?;
            let expected_fee_ata = get_associated_token_address_with_program_id(
                &fee_receiver.key(),
                &mint_key,
                &token_program_key,
            );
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
                        from: vault.clone(),
                        mint: mint_ai.clone(),
                        to: fee_token.clone(),
                        authority: ax_info.clone(),
                    },
                    &[seeds],
                ),
                refund_fee,
                decimals,
            )?;
        }
    }

    // Reclaim vault rent to the owner (best-effort, as before).
    token_interface::close_account(CpiContext::new_with_signer(
        token_prog.key(),
        CloseAccount {
            account: vault.clone(),
            destination: owner.clone(),
            authority: ax_info.clone(),
        },
        &[seeds],
    ))?;
    Ok(())
}
