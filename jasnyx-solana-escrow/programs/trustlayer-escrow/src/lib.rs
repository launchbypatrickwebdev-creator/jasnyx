use anchor_lang::prelude::*;

pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

pub use constants::*;
pub use instructions::*;

pub use error::ErrorCode;
pub use state::{AssetType, AxReleaseMode, AxStatus, AxSwap, Escrow, EscrowOrigin, EscrowStatus, FeePayer};

pub use constants::{
    DEFAULT_SETTLEMENT_FEE_BPS,
    DEFAULT_REFUND_FEE_BPS,
    DEFAULT_CANCELLATION_FEE_BPS,
    MAX_FEE_BPS,
    MIN_ESCROW_DURATION_SECONDS,
    MAX_MILESTONES,
    MIN_MILESTONES,
    TRUSTLAYER_FEE_RECEIVER,
    TRUSTLAYER_ADMIN,
};

declare_id!("99bimYMBRnPkLjFS8CTVy2aUUyoWNC9rLXpaLqUWr7Lb");

#[program]
pub mod trustlayer_escrow {
    use super::*;

    // =================================================
    // BUYER-CREATED ESCROW (one-time = count 1, index 0)
    // =================================================

    pub fn create_escrow(
        ctx: Context<CreateEscrow>,
        deal_id: u64,
        milestone_index: u8,
        milestone_count: u8,
        amount: u64,
        settlement_fee_amount: u64,
        seller: Pubkey,
        deadline: i64,
        asset_type: AssetType,
        mint: Pubkey,
        fee_payer: FeePayer,
    ) -> Result<()> {
        instructions::create_escrow::create_escrow_handler(
            ctx,
            deal_id,
            milestone_index,
            milestone_count,
            amount,
            settlement_fee_amount,
            seller,
            deadline,
            asset_type,
            mint,
            fee_payer,
        )
    }

    pub fn fund_escrow(
        ctx: Context<FundEscrow>,
        deal_id: u64,
        milestone_index: u8,
    ) -> Result<()> {
        instructions::fund_escrow::fund_escrow_handler(ctx, deal_id, milestone_index)
    }

    pub fn fund_escrow_spl<'info>(
        ctx: Context<'info, FundEscrowSpl<'info>>,
        deal_id: u64,
        milestone_index: u8,
    ) -> Result<()> {
        instructions::fund_escrow_spl::fund_escrow_spl_handler(ctx, deal_id, milestone_index)
    }

    // =================================================
    // SELLER-CREATED INVOICE
    // =================================================

    pub fn create_invoice(
        ctx: Context<CreateInvoice>,
        deal_id: u64,
        milestone_index: u8,
        milestone_count: u8,
        amount: u64,
        settlement_fee_amount: u64,
        buyer: Pubkey,
        deadline: i64,
        asset_type: AssetType,
        mint: Pubkey,
        fee_payer: FeePayer,
    ) -> Result<()> {
        instructions::create_invoice::create_invoice_handler(
            ctx,
            deal_id,
            milestone_index,
            milestone_count,
            amount,
            settlement_fee_amount,
            buyer,
            deadline,
            asset_type,
            mint,
            fee_payer,
        )
    }

    pub fn fund_invoice(
        ctx: Context<FundInvoice>,
        deal_id: u64,
        milestone_index: u8,
    ) -> Result<()> {
        instructions::fund_invoice::fund_invoice_handler(ctx, deal_id, milestone_index)
    }

    pub fn fund_invoice_spl<'info>(
        ctx: Context<'info, FundInvoiceSpl<'info>>,
        deal_id: u64,
        milestone_index: u8,
    ) -> Result<()> {
        instructions::fund_invoice_spl::fund_invoice_spl_handler(ctx, deal_id, milestone_index)
    }

    // =================================================
    // NORMAL SETTLEMENT (per milestone PDA)
    // =================================================

    pub fn release(
        ctx: Context<Release>,
        deal_id: u64,
        milestone_index: u8,
        initiator: Pubkey,
    ) -> Result<()> {
        instructions::release::release_handler(ctx, deal_id, milestone_index, initiator)
    }

    pub fn release_spl<'info>(
        ctx: Context<'info, ReleaseSpl<'info>>,
        deal_id: u64,
        milestone_index: u8,
        initiator: Pubkey,
    ) -> Result<()> {
        instructions::release_spl::release_spl_handler(ctx, deal_id, milestone_index, initiator)
    }

    pub fn cancel_unfunded(ctx: Context<CancelUnfunded>, deal_id: u64, milestone_index: u8, initiator: Pubkey) -> Result<()> {
        instructions::cancel_unfunded::cancel_unfunded_handler(ctx, deal_id, milestone_index, initiator)
    }

    pub fn cancel_by_seller(
        ctx: Context<CancelBySeller>,
        deal_id: u64,
        milestone_index: u8,
        initiator: Pubkey,
    ) -> Result<()> {
        instructions::cancel_by_seller::cancel_handler(ctx, deal_id, milestone_index, initiator)
    }

    pub fn cancel_spl<'info>(
        ctx: Context<'info, CancelSpl<'info>>,
        deal_id: u64,
        milestone_index: u8,
        initiator: Pubkey,
    ) -> Result<()> {
        instructions::cancel_spl::cancel_spl_handler(ctx, deal_id, milestone_index, initiator)
    }

    // =================================================
    // DISPUTE + ADMIN (per milestone PDA)
    // =================================================

    pub fn open_dispute(
        ctx: Context<OpenDispute>,
        deal_id: u64,
        milestone_index: u8,
        initiator: Pubkey,
    ) -> Result<()> {
        instructions::open_dispute::open_dispute_handler(ctx, deal_id, milestone_index, initiator)
    }

    pub fn admin_resolve_release(
        ctx: Context<AdminResolveRelease>,
        deal_id: u64,
        milestone_index: u8,
        initiator: Pubkey,
    ) -> Result<()> {
        instructions::admin_resolve_release::admin_resolve_release_handler(
            ctx, deal_id, milestone_index, initiator,
        )
    }

    pub fn admin_resolve_refund(
        ctx: Context<AdminResolveRefund>,
        deal_id: u64,
        milestone_index: u8,
        initiator: Pubkey,
    ) -> Result<()> {
        instructions::admin_resolve_refund::admin_resolve_refund_handler(
            ctx, deal_id, milestone_index, initiator,
        )
    }

    pub fn admin_resolve_release_spl<'info>(
        ctx: Context<'info, AdminResolveReleaseSpl<'info>>,
        deal_id: u64,
        milestone_index: u8,
        initiator: Pubkey,
    ) -> Result<()> {
        instructions::admin_resolve_release_spl::admin_resolve_release_spl_handler(
            ctx, deal_id, milestone_index, initiator,
        )
    }

    pub fn admin_resolve_refund_spl<'info>(
        ctx: Context<'info, AdminResolveRefundSpl<'info>>,
        deal_id: u64,
        milestone_index: u8,
        initiator: Pubkey,
    ) -> Result<()> {
        instructions::admin_resolve_refund_spl::admin_resolve_refund_spl_handler(
            ctx, deal_id, milestone_index, initiator,
        )
    }


    // =================================================
    // AX — 2-leg atomic exchange
    // =================================================

    pub fn create_ax(
        ctx: Context<CreateAx>,
        deal_id: u64,
        amount_a: u64,
        amount_b: u64,
        settlement_fee_amount: u64,
        release_mode: AxReleaseMode,
        release_authority: Pubkey,
        user_a_settlement_destination: Pubkey,
        user_b_settlement_destination: Pubkey,
        expiry_timestamp: i64,
        earliest_settlement_timestamp: i64,
        asset_type_a: AssetType,
        asset_type_b: AssetType,
        mint_a: Pubkey,
        mint_b: Pubkey,
        token_program_a: Pubkey,
        token_program_b: Pubkey,
        fee_source_leg: u8,
        fee_payer: FeePayer,
        cnft_nonce_a: u64,
        cnft_nonce_b: u64,
        cnft_tree_a: Pubkey,
        cnft_tree_b: Pubkey,
        nft_asset_id_a: Pubkey,
        nft_asset_id_b: Pubkey,
    ) -> Result<()> {
        instructions::create_ax::create_ax_handler(
            ctx,
            deal_id,
            amount_a,
            amount_b,
            settlement_fee_amount,
            release_mode,
            release_authority,
            user_a_settlement_destination,
            user_b_settlement_destination,
            expiry_timestamp,
            earliest_settlement_timestamp,
            asset_type_a,
            asset_type_b,
            mint_a,
            mint_b,
            token_program_a,
            token_program_b,
            fee_source_leg,
            fee_payer,
            cnft_nonce_a,
            cnft_nonce_b,
            cnft_tree_a,
            cnft_tree_b,
            nft_asset_id_a,
            nft_asset_id_b,
        )
    }

    /// Same as `create_ax`, but with explicit per-leg platform fees (fee_a / fee_b),
    /// each in that leg's fee asset (SOL/SPL for fungible legs, SOL lamports for NFT legs).
    pub fn create_ax_split(
        ctx: Context<CreateAx>,
        deal_id: u64,
        amount_a: u64,
        amount_b: u64,
        fee_a: u64,
        fee_b: u64,
        release_mode: AxReleaseMode,
        release_authority: Pubkey,
        user_a_settlement_destination: Pubkey,
        user_b_settlement_destination: Pubkey,
        expiry_timestamp: i64,
        earliest_settlement_timestamp: i64,
        asset_type_a: AssetType,
        asset_type_b: AssetType,
        mint_a: Pubkey,
        mint_b: Pubkey,
        token_program_a: Pubkey,
        token_program_b: Pubkey,
        fee_payer: FeePayer,
        cnft_nonce_a: u64,
        cnft_nonce_b: u64,
        cnft_tree_a: Pubkey,
        cnft_tree_b: Pubkey,
        nft_asset_id_a: Pubkey,
        nft_asset_id_b: Pubkey,
    ) -> Result<()> {
        instructions::create_ax_split::create_ax_split_handler(
            ctx,
            deal_id,
            amount_a,
            amount_b,
            fee_a,
            fee_b,
            release_mode,
            release_authority,
            user_a_settlement_destination,
            user_b_settlement_destination,
            expiry_timestamp,
            earliest_settlement_timestamp,
            asset_type_a,
            asset_type_b,
            mint_a,
            mint_b,
            token_program_a,
            token_program_b,
            fee_payer,
            cnft_nonce_a,
            cnft_nonce_b,
            cnft_tree_a,
            cnft_tree_b,
            nft_asset_id_a,
            nft_asset_id_b,
        )
    }

    pub fn fund_ax<'info>(ctx: Context<'info, FundAx<'info>>, deal_id: u64, leg: u8) -> Result<()> {
        instructions::fund_ax::fund_ax_handler(ctx, deal_id, leg)
    }

    pub fn reclaim_ax<'info>(ctx: Context<'info, ReclaimAx<'info>>, deal_id: u64, leg: u8) -> Result<()> {
        instructions::reclaim_ax::reclaim_ax_handler(ctx, deal_id, leg)
    }

    pub fn cancel_ax<'info>(ctx: Context<'info, CancelAx<'info>>, deal_id: u64) -> Result<()> {
        instructions::cancel_ax::cancel_ax_handler(ctx, deal_id)
    }

    /// Close a fully unfunded Ax draft; rent to user_a (initiator).
    pub fn cancel_unfunded_ax(ctx: Context<CancelUnfundedAx>, deal_id: u64) -> Result<()> {
        instructions::cancel_unfunded_ax::cancel_unfunded_ax_handler(ctx, deal_id)
    }

    pub fn release_ax<'info>(ctx: Context<'info, ReleaseAx<'info>>, deal_id: u64) -> Result<()> {
        instructions::release_ax::release_ax_handler(ctx, deal_id)
    }

    pub fn open_dispute_ax(ctx: Context<OpenDisputeAx>, deal_id: u64) -> Result<()> {
        instructions::open_dispute_ax::open_dispute_ax_handler(ctx, deal_id)
    }

    pub fn admin_resolve_release_ax<'info>(ctx: Context<'info, ReleaseAx<'info>>, deal_id: u64) -> Result<()> {
        instructions::admin_resolve_release_ax::admin_resolve_release_ax_handler(ctx, deal_id)
    }

    pub fn admin_resolve_refund_ax<'info>(
        ctx: Context<'info, AdminResolveRefundAx<'info>>,
        deal_id: u64,
    ) -> Result<()> {
        instructions::admin_resolve_refund_ax::admin_resolve_refund_ax_handler(ctx, deal_id)
    }
}
