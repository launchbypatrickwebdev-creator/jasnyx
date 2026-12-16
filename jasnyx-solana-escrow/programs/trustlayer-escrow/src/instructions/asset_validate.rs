use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::ErrorCode;
use crate::state::AssetType;

/// Validate asset for create. Returns (normalized_mint, decimals, token_program_id).
pub fn validate_asset(
    asset_type: AssetType,
    mint: Pubkey,
    decimals_hint: u8,
    token_program: Pubkey,
) -> Result<(Pubkey, u8, Pubkey)> {
    // Devnet wave: pNFT/cNFT not executable end-to-end.
    require!(asset_type != AssetType::Pnft, ErrorCode::PnftRequiresAuthAccounts);
    require!(asset_type != AssetType::Cnft, ErrorCode::CnftRequiresBubblegum);
    match asset_type {
        AssetType::NativeSol => {
            require!(mint == NATIVE_SOL_MINT || mint == Pubkey::default(), ErrorCode::InvalidAssetType);
            Ok((NATIVE_SOL_MINT, SOL_DECIMALS, Pubkey::default()))
        }
        AssetType::Spl => {
            require!(is_supported_spl_mint(&mint), ErrorCode::UnsupportedMint);
            let d = supported_spl_decimals(&mint).ok_or(ErrorCode::UnsupportedMint)?;
            require!(
                is_supported_token_program(&token_program) || token_program == Pubkey::default(),
                ErrorCode::InvalidTokenProgram
            );
            let tp = if token_program == Pubkey::default() {
                anchor_spl::token::ID
            } else {
                token_program
            };
            Ok((mint, d, tp))
        }
        AssetType::Nft | AssetType::Pnft => {
            // Any mint allowed for NFT families (client + off-chain verify metadata).
            require!(mint != Pubkey::default() && mint != NATIVE_SOL_MINT, ErrorCode::InvalidTokenMint);
            let tp = if token_program == Pubkey::default() {
                anchor_spl::token::ID
            } else {
                require!(is_supported_token_program(&token_program), ErrorCode::InvalidTokenProgram);
                token_program
            };
            // Metaplex programmable NFT transfer requires the classic Token program path.
            if asset_type == AssetType::Pnft {
                require_keys_eq!(tp, anchor_spl::token::ID, ErrorCode::InvalidTokenProgram);
            }
            // NFT decimals typically 0
            let d = if decimals_hint > 0 { decimals_hint } else { 0 };
            Ok((mint, d, tp))
        }
        AssetType::Cnft => {
            // The enum and stored cNFT fields remain for forward compatibility, but this
            // program has no complete Bubblegum transfer lifecycle yet; reject at creation.
            let _ = mint;
            err!(ErrorCode::CnftRequiresBubblegum)
        }
    }
}

pub fn require_nft_amount(asset_type: AssetType, amount: u64) -> Result<()> {
    if asset_type.is_nft_family() {
        require!(amount == 1, ErrorCode::InvalidNftAmount);
    }
    Ok(())
}

pub fn require_fee_not_from_nft(asset_type: AssetType) -> Result<()> {
    require!(!asset_type.is_nft_family(), ErrorCode::FeeFromNftNotAllowed);
    Ok(())
}

/// Fee sanity cap (not a pricing rule).
/// - Fungible / SOL leg: fee <= MAX_FEE_BPS of that leg's amount (rounded up).
/// - NFT-family leg: fee is SOL lamports, capped at MAX_NFT_SOL_FEE_LAMPORTS.
pub fn require_fee_within_cap(asset_type: AssetType, leg_amount: u64, fee: u64) -> Result<()> {
    require!(fee > 0, ErrorCode::InvalidSettlementFee);
    if asset_type.is_nft_family() {
        require!(fee >= MIN_NFT_SOL_FEE_LAMPORTS, ErrorCode::FeeBelowMinimum);
        require!(fee <= MAX_NFT_SOL_FEE_LAMPORTS, ErrorCode::FeeExceedsCap);
    } else {
        let cap = ((leg_amount as u128) * (MAX_FEE_BPS as u128) + 9_999u128) / 10_000u128;
        require!((fee as u128) <= cap, ErrorCode::FeeExceedsCap);
    }
    Ok(())
}

/// Fungible fee floor: fee >= amount * bps / 10_000 (floor), at least 1.
pub fn require_fungible_fee_floor(amount: u64, fee: u64, bps: u16) -> Result<()> {
    let min_fee = (amount as u128)
        .checked_mul(bps as u128)
        .ok_or(ErrorCode::MathOverflow)?
        .checked_div(10_000u128)
        .ok_or(ErrorCode::MathOverflow)? as u64;
    let min_fee = min_fee.max(1);
    require!(fee >= min_fee, ErrorCode::FeeBelowMinimum);
    Ok(())
}

pub fn require_min_sol_principal(asset_type: AssetType, amount: u64) -> Result<()> {
    if asset_type.is_native_sol() {
        require!(amount >= MIN_SOL_PRINCIPAL_LAMPORTS, ErrorCode::SolPrincipalTooSmall);
    }
    Ok(())
}

/// Cheap on-chain check that a mint is shaped like a 1/1 NFT: owned by Token or Token-2022,
/// initialized, decimals == 0 and supply == 1. Reads the fixed 82-byte base Mint layout
/// (identical for both token programs). It does NOT prove Metaplex metadata / collection.
pub fn require_nft_mint_shape(mint: &AccountInfo) -> Result<()> {
    let owner: Pubkey = *mint.owner;
    // This wave: classic Token program only for NFT mints (no Token-2022 NFT).
    require!(owner == anchor_spl::token::ID, ErrorCode::NftRequiresClassicToken);
    let data = mint.try_borrow_data()?;
    require!(data.len() >= 82, ErrorCode::InvalidNftMint);
    require!(data[45] == 1, ErrorCode::InvalidNftMint); // is_initialized
    let supply_bytes: [u8; 8] = data[36..44]
        .try_into()
        .map_err(|_| error!(ErrorCode::InvalidNftMint))?;
    let supply = u64::from_le_bytes(supply_bytes);
    let decimals = data[44];
    require!(decimals == 0 && supply == 1, ErrorCode::InvalidNftMint);
    Ok(())
}
