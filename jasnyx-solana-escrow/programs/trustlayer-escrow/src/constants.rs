use anchor_lang::prelude::*;
use anchor_spl::token::ID as SPL_TOKEN_PROGRAM_ID;
use anchor_spl::token_2022::ID as TOKEN_2022_PROGRAM_ID;

// =====================================================
// TRUSTLAYER FEES
// =====================================================

#[constant]
pub const DEFAULT_SETTLEMENT_FEE_BPS: u16 = 250; // 2.5% 1-leg fungible

#[constant]
pub const DEFAULT_REFUND_FEE_BPS: u16 = 50; // 0.5% admin/refund path

#[constant]
/// Cancellation fee: 0.2% (20 bps). Unfunded cancel may still be free off-chain policy.
pub const DEFAULT_CANCELLATION_FEE_BPS: u16 = 20;

#[constant]
pub const MAX_FEE_BPS: u16 = 1000;

/// Sanity ceiling for an NFT-leg platform fee paid in SOL (lamports) = 10 SOL.
/// This is NOT a pricing rule (the app still computes the fee); it only stops absurd
/// values from being accepted at create time. Tune before mainnet.
pub const MAX_NFT_SOL_FEE_LAMPORTS: u64 = 10_000_000_000;

// =====================================================
// ESCROW CONFIGURATION
// =====================================================

/// Optional minimum gap when a deadline timestamp is still supplied
/// at create time. 1-leg deadline is metadata only — it does NOT block party release. Ax expiry duration starts when both legs are funded.
#[constant]
pub const MIN_ESCROW_DURATION_SECONDS: i64 = 60;

/// Ax dispute must sit this long before a funded party may reclaim their own leg.
pub const DISPUTE_STALE_SECONDS: i64 = 7 * 24 * 60 * 60;

/// Minimum native-SOL principal so net payouts stay above typical rent-exempt dust.
pub const MIN_SOL_PRINCIPAL_LAMPORTS: u64 = 1_000_000; // 0.001 SOL

/// Minimum SOL fee for NFT-family legs (stops 1-lamport fees).
pub const MIN_NFT_SOL_FEE_LAMPORTS: u64 = 10_000; // 0.00001 SOL floor for devnet tests


#[constant]
pub const MAX_MILESTONES: u8 = 10;

#[constant]
pub const MIN_MILESTONES: u8 = 1;

// =====================================================
// TRUSTLAYER FEE RECEIVER
// =====================================================

#[constant]
pub const TRUSTLAYER_FEE_RECEIVER: Pubkey =
    pubkey!("CMcXTJKpD5YPgLhoh8eacbe6S9ptRGasJhoDgy1yRny3");

// =====================================================
// TRUSTLAYER ADMIN (single key for now — change if needed)
// Used only for admin_resolve_release / admin_resolve_refund.
// =====================================================

#[constant]
pub const TRUSTLAYER_ADMIN: Pubkey =
    pubkey!("EWMn7d8QLMu1azzgNTyGA3vMub5yMaVJYc7Fxdjad7Q6");

// =====================================================
// ASSET CONSTANTS
// =====================================================

pub const SOL_DECIMALS: u8 = 9;

/// Native SOL has no mint. Use zero pubkey.
pub const NATIVE_SOL_MINT: Pubkey = Pubkey::new_from_array([0u8; 32]);

// =====================================================
// SUPPORTED SOLANA SPL / TOKEN-2022 STABLES
// =====================================================
// Allowlist only. Economic model stays single-asset escrow.
// Cluster note:
// - USDC below is Circle *devnet* mint (current deploy).
// - EURC: Circle lists same mint for Solana mainnet & devnet.
// - USDT / PYUSD / USDS / FDUSD mints below are the well-known *mainnet*
//   addresses; on pure devnet you may not hold real balances of those mints.
// Mainnet program build should switch USDC to:
//   EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v

/// Circle USDC (devnet in this build)
pub const USDC_MINT: Pubkey =
    pubkey!("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");

/// Tether USDT (mainnet mint address)
pub const USDT_MINT: Pubkey =
    pubkey!("Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB");

/// Circle EURC (euro) — Solana
pub const EURC_MINT: Pubkey =
    pubkey!("HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr");

/// PayPal USD (PYUSD) — Solana mainnet; often Token-2022
pub const PYUSD_MINT: Pubkey =
    pubkey!("2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo");

/// Sky USDS — Solana mainnet
pub const USDS_MINT: Pubkey =
    pubkey!("USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA");

/// First Digital USD (FDUSD) — Solana mainnet
pub const FDUSD_MINT: Pubkey =
    pubkey!("9zNQRsGLjNKwCUU5Gq5LR8beUCPzQMVMqKAi3SSZh54u");

// Mainnet USDC (uncomment when building the mainnet program):
// pub const USDC_MINT: Pubkey =
//     pubkey!("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");

pub const USDC_DECIMALS: u8 = 6;
pub const USDT_DECIMALS: u8 = 6;
pub const EURC_DECIMALS: u8 = 6;
pub const PYUSD_DECIMALS: u8 = 6;
pub const USDS_DECIMALS: u8 = 6;
pub const FDUSD_DECIMALS: u8 = 6;

pub fn supported_spl_decimals(mint: &Pubkey) -> Option<u8> {
    if *mint == USDC_MINT {
        Some(USDC_DECIMALS)
    } else if *mint == USDT_MINT {
        Some(USDT_DECIMALS)
    } else if *mint == EURC_MINT {
        Some(EURC_DECIMALS)
    } else if *mint == PYUSD_MINT {
        Some(PYUSD_DECIMALS)
    } else if *mint == USDS_MINT {
        Some(USDS_DECIMALS)
    } else if *mint == FDUSD_MINT {
        Some(FDUSD_DECIMALS)
    } else {
        None
    }
}

pub fn is_supported_spl_mint(mint: &Pubkey) -> bool {
    supported_spl_decimals(mint).is_some()
}

pub fn is_supported_token_program(program: &Pubkey) -> bool {
    *program == SPL_TOKEN_PROGRAM_ID || *program == TOKEN_2022_PROGRAM_ID
}


/// PDA seeds: ["ax", deal_id_le, user_a, user_b]
pub const AX_SEED: &[u8] = b"ax";

/// Metaplex Bubblegum program (cNFT transfers — client passes as remaining / future CPI).
pub const BUBBLEGUM_PROGRAM_ID: Pubkey =
    pubkey!("BGUMAp9Gq7iTEuizy4pqaxsNyzbSRQFEPHcJVUysfri");

/// Token Metadata program (pNFT token records / rules).
pub const TOKEN_METADATA_PROGRAM_ID: Pubkey =
    pubkey!("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

/// Metaplex Token Auth Rules (pNFT programmable config).
pub const AUTH_RULES_PROGRAM_ID: Pubkey =
    pubkey!("auth9SigNpDKz4sJJ1DfCTuZrZNSAgh9sFD3rboVmgg");

/// Sysvar instructions (required by Token Metadata TransferV1).
pub const SYSVAR_INSTRUCTIONS_ID: Pubkey =
    pubkey!("Sysvar1nstructions1111111111111111111111111");
