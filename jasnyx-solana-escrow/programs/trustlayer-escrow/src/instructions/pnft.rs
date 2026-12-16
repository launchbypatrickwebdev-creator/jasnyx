//! Programmable NFT (pNFT) transfer via Metaplex Token Metadata TransferV1.
//!
//! Client must pass remaining accounts in this order when asset_type == Pnft:
//! 0. metadata (PDA of mint) — writable
//! 1. edition (or Token Metadata program id if none) — optional
//! 2. owner_token_record (source) — writable
//! 3. dest_token_record (destination) — writable
//! 4. authorization_rules (or AUTH_RULES_PROGRAM_ID if none)
//! 5. authorization_rules_program (AUTH_RULES_PROGRAM_ID)
//! 6. sysvar instructions
//! 7. token_metadata_program (TOKEN_METADATA_PROGRAM_ID)
//!
//! Simple Nft (non-programmable) continues to use TransferChecked only.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    instruction::{AccountMeta, Instruction},
    program::{invoke, invoke_signed},
};

use crate::constants::{AUTH_RULES_PROGRAM_ID, SYSVAR_INSTRUCTIONS_ID, TOKEN_METADATA_PROGRAM_ID};
use crate::error::ErrorCode;
use crate::state::AssetType;

/// Metaplex Token Metadata TransferV1 serialized discriminator bytes.
/// The generated instruction serializes `discriminator: u8 = 49` followed by
/// `transferV1Discriminator: u8 = 0` (not an Anchor 8-byte discriminator).
const TRANSFER_V1_IX: [u8; 2] = [49, 0];

pub const PNFT_REMAINING_LEN: usize = 8;

pub struct PnftTransferAccounts<'info> {
    pub token: AccountInfo<'info>,
    pub token_record: AccountInfo<'info>,
    pub mint: AccountInfo<'info>,
    pub metadata: AccountInfo<'info>,
    pub edition: AccountInfo<'info>,
    pub destination_token: AccountInfo<'info>,
    pub destination: AccountInfo<'info>,
    pub destination_token_record: AccountInfo<'info>,
    pub authority: AccountInfo<'info>,
    pub payer: AccountInfo<'info>,
    pub system_program: AccountInfo<'info>,
    pub sysvar_instructions: AccountInfo<'info>,
    pub spl_token_program: AccountInfo<'info>,
    pub spl_ata_program: AccountInfo<'info>,
    pub authorization_rules_program: AccountInfo<'info>,
    pub authorization_rules: AccountInfo<'info>,
    pub token_metadata_program: AccountInfo<'info>,
}

/// Parse remaining accounts for pNFT TransferV1.
pub fn parse_pnft_remaining<'info>(
    remaining: &[AccountInfo<'info>],
) -> Result<(
    AccountInfo<'info>, // metadata
    AccountInfo<'info>, // edition
    AccountInfo<'info>, // owner token record
    AccountInfo<'info>, // dest token record
    AccountInfo<'info>, // auth rules
    AccountInfo<'info>, // auth rules program
    AccountInfo<'info>, // sysvar instructions
    AccountInfo<'info>, // token metadata program
)> {
    require!(
        remaining.len() >= PNFT_REMAINING_LEN,
        ErrorCode::PnftRequiresAuthAccounts
    );
    Ok((
        remaining[0].clone(),
        remaining[1].clone(),
        remaining[2].clone(),
        remaining[3].clone(),
        remaining[4].clone(),
        remaining[5].clone(),
        remaining[6].clone(),
        remaining[7].clone(),
    ))
}

pub fn require_pnft_remaining_if_needed<'info>(
    asset_type: AssetType,
    remaining: &[AccountInfo<'info>],
) -> Result<()> {
    if asset_type == AssetType::Pnft {
        require!(
            remaining.len() >= PNFT_REMAINING_LEN,
            ErrorCode::PnftRequiresAuthAccounts
        );
        // Basic program id checks
        let meta_prog = remaining[7].key();
        require_keys_eq!(
            meta_prog,
            TOKEN_METADATA_PROGRAM_ID,
            ErrorCode::PnftRequiresAuthAccounts
        );
        let sysvar = remaining[6].key();
        require_keys_eq!(
            sysvar,
            SYSVAR_INSTRUCTIONS_ID,
            ErrorCode::PnftRequiresAuthAccounts
        );
    }
    Ok(())
}

/// Transfer amount (almost always 1) for pNFT using TransferV1 CPI.
pub fn transfer_pnft<'info>(
    amount: u64,
    authority_is_signer: bool,
    signer_seeds: &[&[&[u8]]],
    token: AccountInfo<'info>,
    mint: AccountInfo<'info>,
    destination_token: AccountInfo<'info>,
    destination: AccountInfo<'info>,
    authority: AccountInfo<'info>,
    payer: AccountInfo<'info>,
    system_program: AccountInfo<'info>,
    spl_token_program: AccountInfo<'info>,
    spl_ata_program: AccountInfo<'info>,
    remaining: &[AccountInfo<'info>],
) -> Result<()> {
    let (metadata, edition, token_record, dest_token_record, auth_rules, auth_rules_prog, sysvar_ix, meta_prog) =
        parse_pnft_remaining(remaining)?;

    require_keys_eq!(
        meta_prog.key(),
        TOKEN_METADATA_PROGRAM_ID,
        ErrorCode::PnftRequiresAuthAccounts
    );
    require_keys_eq!(
        auth_rules_prog.key(),
        AUTH_RULES_PROGRAM_ID,
        ErrorCode::PnftRequiresAuthAccounts
    );

    // TransferV1 data is Borsh-encoded as:
    // discriminator u8 (49), transferV1 discriminator u8 (0), amount u64,
    // authorizationData Option (0 = None). This helper intentionally does not
    // support custom authorization-data payloads.
    let mut data = Vec::with_capacity(11);
    data.extend_from_slice(&TRANSFER_V1_IX);
    data.extend_from_slice(&amount.to_le_bytes());
    data.push(0); // Option<AuthorizationData>::None

    let authority_is_signer = authority_is_signer || !signer_seeds.is_empty();
    let metas = vec![
        AccountMeta::new(token.key(), false),
        AccountMeta::new_readonly(authority.key(), false), // tokenOwner
        AccountMeta::new(destination_token.key(), false),
        AccountMeta::new_readonly(destination.key(), false), // destinationOwner
        AccountMeta::new_readonly(mint.key(), false),
        AccountMeta::new(metadata.key(), false),
        AccountMeta::new_readonly(edition.key(), false),
        AccountMeta::new(token_record.key(), false),
        AccountMeta::new(dest_token_record.key(), false),
        AccountMeta::new_readonly(authority.key(), authority_is_signer),
        AccountMeta::new(payer.key(), true),
        AccountMeta::new_readonly(system_program.key(), false),
        AccountMeta::new_readonly(sysvar_ix.key(), false),
        AccountMeta::new_readonly(spl_token_program.key(), false),
        AccountMeta::new_readonly(spl_ata_program.key(), false),
        AccountMeta::new_readonly(auth_rules_prog.key(), false),
        AccountMeta::new_readonly(auth_rules.key(), false),
    ];

    let ix = Instruction {
        program_id: TOKEN_METADATA_PROGRAM_ID,
        accounts: metas,
        data,
    };

    // The Token Metadata program account itself is supplied to invoke after
    // the 17 accounts listed in the instruction metas.
    let infos = [
        token,
        authority.clone(), // tokenOwner
        destination_token,
        destination,
        mint,
        metadata,
        edition,
        token_record,
        dest_token_record,
        authority,
        payer,
        system_program,
        sysvar_ix,
        spl_token_program,
        spl_ata_program,
        auth_rules_prog,
        auth_rules,
        meta_prog,
    ];

    if signer_seeds.is_empty() {
        invoke(&ix, &infos)?;
    } else {
        invoke_signed(&ix, &infos, signer_seeds)?;
    }
    Ok(())
}

/// Route: simple NFT → caller uses TransferChecked; pNFT → TransferV1.
pub fn is_pnft(asset_type: AssetType) -> bool {
    asset_type == AssetType::Pnft
}
