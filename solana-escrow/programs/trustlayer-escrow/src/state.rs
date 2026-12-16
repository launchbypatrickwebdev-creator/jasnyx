use anchor_lang::prelude::*;

// =====================================================
// 1-LEG ESCROW
// =====================================================

#[account]
#[derive(InitSpace)]
pub struct Escrow {
    pub deal_id: u64,
    pub milestone_index: u8,
    pub milestone_count: u8,
    pub initiator: Pubkey,
    pub origin: EscrowOrigin,
    pub buyer: Pubkey,
    pub seller: Pubkey,

    pub asset_type: AssetType,
    pub mint: Pubkey,
    pub decimals: u8,
    pub token_program: Pubkey,
    pub amount: u64,

    pub settlement_fee_bps: u16,
    pub settlement_fee_amount: u64,
    pub refund_fee_bps: u16,
    pub refund_fee_amount: u64,
    /// Always 0 — TrustLayer does not charge cancel fees.
    pub cancellation_fee_bps: u16,
    pub cancellation_fee_amount: u64,

    /// Who economically pays settlement fee (and refund fee source).
    pub fee_payer: FeePayer,

    pub funded: bool,
    /// SOL lamports locked for NFT platform fee (0 for fungible).
    pub sol_fee_locked: u64,
    pub total_locked: u64,
    pub created_at: i64,
    pub deadline: i64,
    pub status: EscrowStatus,
    pub dispute_opened_at: i64,
    pub bump: u8,

    // ---- NFT / compressed metadata (unused for SOL/SPL fungible) ----
    /// Leaf id / nonce for cNFT; 0 if N/A.
    pub cnft_nonce: u64,
    /// Merkle tree id for cNFT; default if N/A.
    pub cnft_tree: Pubkey,
    /// Asset id / data hash placeholder for cNFT/pNFT client verification.
    pub nft_asset_id: Pubkey,
}

// =====================================================
// AX — 2-LEG ATOMIC EXCHANGE
// =====================================================

#[account]
#[derive(InitSpace)]
pub struct AxSwap {
    pub deal_id: u64,
    pub user_a: Pubkey,
    pub user_b: Pubkey,

    pub asset_type_a: AssetType,
    pub asset_type_b: AssetType,
    pub mint_a: Pubkey,
    pub mint_b: Pubkey,
    pub decimals_a: u8,
    pub decimals_b: u8,
    pub token_program_a: Pubkey,
    pub token_program_b: Pubkey,

    pub amount_a: u64,
    pub amount_b: u64,

    /// Legacy single-rate metadata; non-authoritative for Ax, especially split-fee deals.
    pub settlement_fee_bps: u16,
    /// Legacy single-fee metadata; non-authoritative for split Ax deals (see per-leg fields).
    pub settlement_fee_amount: u64,
    /// Per-leg fee: same asset as leg if fungible; SOL lamports if NFT leg.
    pub settlement_fee_a: u64,
    pub settlement_fee_b: u64,
    pub sol_fee_locked_a: u64,
    pub sol_fee_locked_b: u64,
    /// 0 = fee on A, 1 = fee on B, 2 = split both legs.
    pub fee_source_leg: u8,
    pub fee_payer: FeePayer,

    pub release_mode: AxReleaseMode,
    pub release_authority: Pubkey,
    pub user_a_settlement_destination: Pubkey,
    pub user_b_settlement_destination: Pubkey,

    pub expiry_timestamp: i64,
    pub earliest_settlement_timestamp: i64,

    pub funded_a: bool,
    pub funded_b: bool,
    pub locked_a: u64,
    pub locked_b: u64,

    /// Set once when both legs first become funded. Ax expiry clock starts here.
    pub both_funded_at: i64,
    /// Set when open_dispute_ax succeeds.
    pub disputed_at: i64,
    /// Seconds after both_funded_at until party release expires (from create inputs).
    pub expiry_duration_seconds: i64,

    pub status: AxStatus,
    pub created_at: i64,
    pub bump: u8,

    pub cnft_nonce_a: u64,
    pub cnft_nonce_b: u64,
    pub cnft_tree_a: Pubkey,
    pub cnft_tree_b: Pubkey,
    pub nft_asset_id_a: Pubkey,
    pub nft_asset_id_b: Pubkey,
}

// =====================================================
// ENUMS
// =====================================================

/// Solana asset kind supported by TrustLayer escrow + Ax.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum AssetType {
    /// Native SOL (mint = zero pubkey).
    NativeSol,
    /// Fungible SPL Token or Token-2022 (allowlisted or validated).
    Spl,
    /// Simple 1/1 NFT (classic or Token-2022 NFT token account).
    Nft,
    /// Metaplex programmable NFT (token account + rules / token record).
    Pnft,
    /// Compressed NFT (Bubblegum leaf; tree + nonce stored on account).
    Cnft,
}

impl AssetType {
    pub fn is_nft_family(self) -> bool {
        matches!(self, AssetType::Nft | AssetType::Pnft | AssetType::Cnft)
    }
    pub fn is_fungible(self) -> bool {
        matches!(self, AssetType::NativeSol | AssetType::Spl)
    }
    pub fn uses_token_account(self) -> bool {
        matches!(
            self,
            AssetType::Spl | AssetType::Nft | AssetType::Pnft
        )
    }
    pub fn is_native_sol(self) -> bool {
        matches!(self, AssetType::NativeSol)
    }
    pub fn is_cnft(self) -> bool {
        matches!(self, AssetType::Cnft)
    }
}

/// Who bears settlement fee economically.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum FeePayer {
    /// Depositor locks amount + fee (current TrustLayer default).
    Funder,
    /// Depositor locks amount only; fee carved from receiver proceeds on release.
    Receiver,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum EscrowOrigin {
    BuyerCreated,
    SellerCreated,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum EscrowStatus {
    Active,
    Released,
    Refunded,
    CancelledBySeller,
    Disputed,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum AxStatus {
    Active,
    Released,
    Cancelled,
    Refunded,
    Disputed,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum AxReleaseMode {
    Parties,
    Authority,
    AuthorityOrParties,
}
