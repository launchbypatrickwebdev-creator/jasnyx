use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::ErrorCode;
use crate::state::{AxReleaseMode, AxSwap, AssetType, FeePayer};

#[derive(Accounts)]
#[instruction(deal_id: u64)]
pub struct CreateAx<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,

    /// CHECK: party A
    pub user_a: UncheckedAccount<'info>,
    /// CHECK: party B
    pub user_b: UncheckedAccount<'info>,

    #[account(
        init,
        payer = payer,
        space = 8 + AxSwap::INIT_SPACE,
        seeds = [
            AX_SEED,
            deal_id.to_le_bytes().as_ref(),
            user_a.key().as_ref(),
            user_b.key().as_ref()
        ],
        bump
    )]
    pub ax: Account<'info, AxSwap>,

    pub system_program: Program<'info, System>,
}

/// Disabled: use `create_ax_split` with fee_a and fee_b both > 0.
pub fn create_ax_handler(
    _ctx: Context<CreateAx>,
    _deal_id: u64,
    _amount_a: u64,
    _amount_b: u64,
    _settlement_fee_amount: u64,
    _release_mode: AxReleaseMode,
    _release_authority: Pubkey,
    _user_a_settlement_destination: Pubkey,
    _user_b_settlement_destination: Pubkey,
    _expiry_timestamp: i64,
    _earliest_settlement_timestamp: i64,
    _asset_type_a: AssetType,
    _asset_type_b: AssetType,
    _mint_a: Pubkey,
    _mint_b: Pubkey,
    _token_program_a: Pubkey,
    _token_program_b: Pubkey,
    _fee_source_leg: u8,
    _fee_payer: FeePayer,
    _cnft_nonce_a: u64,
    _cnft_nonce_b: u64,
    _cnft_tree_a: Pubkey,
    _cnft_tree_b: Pubkey,
    _nft_asset_id_a: Pubkey,
    _nft_asset_id_b: Pubkey,
) -> Result<()> {
    err!(ErrorCode::UseCreateAxSplit)
}
