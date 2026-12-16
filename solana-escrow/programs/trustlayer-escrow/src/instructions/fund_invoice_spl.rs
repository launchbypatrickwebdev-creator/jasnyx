use anchor_lang::prelude::*;
use anchor_lang::system_program;
use anchor_spl::{
    associated_token::{
        create_idempotent, get_associated_token_address_with_program_id, AssociatedToken,
        Create as CreateAta,
    },
    token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked},
};

use crate::constants::*;
use crate::error::ErrorCode;
use crate::state::{AssetType, Escrow, EscrowOrigin, EscrowStatus, FeePayer};
use crate::instructions::asset_validate::require_nft_mint_shape;
use crate::instructions::pnft;

#[derive(Accounts)]
#[instruction(deal_id: u64, milestone_index: u8)]
pub struct FundInvoiceSpl<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,

    /// CHECK: Validated against escrow.seller
    pub seller: UncheckedAccount<'info>,

    pub mint_account: InterfaceAccount<'info, Mint>,

    #[account(mut)]
    pub buyer_token_account: InterfaceAccount<'info, TokenAccount>,

    /// CHECK: Canonical escrow PDA ATA
    #[account(mut)]
    pub escrow_token_account: UncheckedAccount<'info>,

    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,

    #[account(
        mut,
        seeds = [
            b"escrow",
            seller.key().as_ref(),
            deal_id.to_le_bytes().as_ref(),
            &[milestone_index]
        ],
        bump = escrow.bump,
        constraint = escrow.deal_id == deal_id @ ErrorCode::InvalidDealId,
        constraint = escrow.milestone_index == milestone_index @ ErrorCode::InvalidMilestone,
        constraint = escrow.origin == EscrowOrigin::SellerCreated @ ErrorCode::InvalidEscrowOrigin,
        constraint = escrow.buyer == buyer.key() @ ErrorCode::InvalidBuyer,
        constraint = escrow.seller == seller.key() @ ErrorCode::InvalidSeller,
        constraint = (escrow.asset_type == AssetType::Spl || escrow.asset_type == AssetType::Nft || escrow.asset_type == AssetType::Pnft) @ ErrorCode::InvalidAssetType,
        constraint = escrow.status == EscrowStatus::Active @ ErrorCode::EscrowNotActive,
        constraint = !escrow.funded @ ErrorCode::EscrowAlreadyFunded,
        constraint = escrow.mint == mint_account.key() @ ErrorCode::InvalidTokenMint,
    )]
    pub escrow: Account<'info, Escrow>,

    pub system_program: Program<'info, System>,
}

pub fn fund_invoice_spl_handler<'info>(ctx: Context<'info, FundInvoiceSpl<'info>>, _deal_id: u64, _milestone_index: u8) -> Result<()> {
    // Token program is bound to the mint's owner HERE (classic Token or Token-2022). Create only
    // stores classic Token as a placeholder and nothing is locked yet (`!escrow.funded`), so this
    // is what lets one-leg escrows use Token-2022 mints. Release / cancel / admin paths keep
    // checking `escrow.token_program`, which is rewritten below on a successful fund.
    let mint_owner: Pubkey = *ctx.accounts.mint_account.to_account_info().owner;
    require_keys_eq!(
        mint_owner,
        ctx.accounts.token_program.key(),
        ErrorCode::InvalidTokenProgram
    );
    // Metaplex pNFT transfers go through Token Metadata, which is classic-Token only.
    if pnft::is_pnft(ctx.accounts.escrow.asset_type) {
        require_keys_eq!(
            ctx.accounts.token_program.key(),
            anchor_spl::token::ID,
            ErrorCode::InvalidTokenProgram
        );
    }

    // Fungible: allowlist. NFT/pNFT: any mint, amount already fixed at create.
    if ctx.accounts.escrow.asset_type == AssetType::Spl {
        require!(
            is_supported_spl_mint(&ctx.accounts.mint_account.key()),
            ErrorCode::UnsupportedMint
        );
        let expected_decimals = supported_spl_decimals(&ctx.accounts.mint_account.key())
            .ok_or(ErrorCode::UnsupportedMint)?;
        require!(
            ctx.accounts.mint_account.decimals == expected_decimals,
            ErrorCode::InvalidTokenDecimals
        );
    } else {
        // Nft / Pnft
        require!(ctx.accounts.escrow.amount == 1, ErrorCode::InvalidNftAmount);
        // decimals == 0 && supply == 1 (blocks fungible tokens labelled as NFT).
        require_nft_mint_shape(&ctx.accounts.mint_account.to_account_info())?;
    }

    require_keys_eq!(
        ctx.accounts.buyer_token_account.mint,
        ctx.accounts.mint_account.key(),
        ErrorCode::InvalidTokenMint
    );

    require_keys_eq!(
        ctx.accounts.buyer_token_account.owner,
        ctx.accounts.buyer.key(),
        ErrorCode::InvalidTokenAccountOwner
    );

    let expected_escrow_ata = get_associated_token_address_with_program_id(
        &ctx.accounts.escrow.key(),
        &ctx.accounts.mint_account.key(),
        &ctx.accounts.token_program.key(),
    );

    require_keys_eq!(
        ctx.accounts.escrow_token_account.key(),
        expected_escrow_ata,
        ErrorCode::InvalidEscrowTokenAccount
    );

    let amount = ctx.accounts.escrow.amount;
    let fee = ctx.accounts.escrow.settlement_fee_amount;
    let total_locked = if ctx.accounts.escrow.asset_type.is_nft_family() {
        ctx.accounts.escrow.amount
    } else {
        match ctx.accounts.escrow.fee_payer {
            FeePayer::Funder => ctx.accounts.escrow.amount
                .checked_add(ctx.accounts.escrow.settlement_fee_amount)
                .ok_or(ErrorCode::MathOverflow)?,
            FeePayer::Receiver => ctx.accounts.escrow.amount,
        }
    };

    require!(
        ctx.accounts.buyer_token_account.amount >= total_locked,
        ErrorCode::InsufficientTokenBalance
    );

    let create_accounts = CreateAta {
        payer: ctx.accounts.buyer.to_account_info(),
        associated_token: ctx.accounts.escrow_token_account.to_account_info(),
        authority: ctx.accounts.escrow.to_account_info(),
        mint: ctx.accounts.mint_account.to_account_info(),
        system_program: ctx.accounts.system_program.to_account_info(),
        token_program: ctx.accounts.token_program.to_account_info(),
    };

    create_idempotent(CpiContext::new(
        ctx.accounts.associated_token_program.key(),
        create_accounts,
    ))?;

    let transfer_accounts = TransferChecked {
        from: ctx.accounts.buyer_token_account.to_account_info(),
        mint: ctx.accounts.mint_account.to_account_info(),
        to: ctx.accounts.escrow_token_account.to_account_info(),
        authority: ctx.accounts.buyer.to_account_info(),
    };

    if pnft::is_pnft(ctx.accounts.escrow.asset_type) {
        pnft::require_pnft_remaining_if_needed(
            ctx.accounts.escrow.asset_type,
            ctx.remaining_accounts,
        )?;
        pnft::transfer_pnft(
            total_locked,
            true,
            &[],
            ctx.accounts.buyer_token_account.to_account_info(),
            ctx.accounts.mint_account.to_account_info(),
            ctx.accounts.escrow_token_account.to_account_info(),
            ctx.accounts.escrow.to_account_info(),
            ctx.accounts.buyer.to_account_info(),
            ctx.accounts.buyer.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            ctx.accounts.token_program.to_account_info(),
            ctx.accounts.associated_token_program.to_account_info(),
            ctx.remaining_accounts,
        )?;
    } else {
        token_interface::transfer_checked(
            CpiContext::new(ctx.accounts.token_program.key(), transfer_accounts),
            total_locked,
            ctx.accounts.escrow.decimals,
        )?;
    }

    let mut sol_fee = 0u64;
    if ctx.accounts.escrow.asset_type.is_nft_family() && ctx.accounts.escrow.settlement_fee_amount > 0 {
        sol_fee = ctx.accounts.escrow.settlement_fee_amount
            .checked_add(ctx.accounts.escrow.refund_fee_amount)
            .ok_or(ErrorCode::MathOverflow)?;
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                system_program::Transfer {
                    from: ctx.accounts.buyer.to_account_info(),
                    to: ctx.accounts.escrow.to_account_info(),
                },
            ),
            sol_fee,
        )?;
    }
    ctx.accounts.escrow.token_program = ctx.accounts.token_program.key();
    ctx.accounts.escrow.total_locked = total_locked;
    ctx.accounts.escrow.sol_fee_locked = sol_fee;
    ctx.accounts.escrow.funded = true;
    msg!("invoice funded sol_fee={}", sol_fee);
    msg!("Buyer: {}", ctx.accounts.buyer.key());
    msg!("Amount: {}", amount);
    msg!("Settlement fee: {}", fee);
    msg!("Total locked: {}", total_locked);

    Ok(())
}