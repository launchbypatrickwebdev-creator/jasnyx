use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::{
        create_idempotent, get_associated_token_address_with_program_id, AssociatedToken,
        Create as CreateAta,
    },
    token_interface::{self, CloseAccount, Mint, TokenAccount, TokenInterface, TransferChecked},
};

use crate::constants::*;
use crate::error::ErrorCode;
use crate::instructions::pnft;
use crate::state::{AssetType, Escrow, EscrowOrigin, EscrowStatus, FeePayer};

#[derive(Accounts)]
#[instruction(deal_id: u64, milestone_index: u8, initiator: Pubkey)]
pub struct AdminResolveReleaseSpl<'info> {
    #[account(
        mut,
        address = TRUSTLAYER_ADMIN @ ErrorCode::UnauthorizedAdmin
    )]
    pub admin: Signer<'info>,

    /// CHECK: Buyer account (rent destination / validation only).
    #[account(mut)]
    pub buyer: UncheckedAccount<'info>,

    /// CHECK: Validated against escrow.initiator; receives PDA rent on close.
    #[account(mut)]
    pub initiator: UncheckedAccount<'info>,

    /// CHECK: Validated against escrow.seller
    #[account(mut)]
    pub seller: UncheckedAccount<'info>,

    /// CHECK: This is the TrustLayer fee receiver wallet.
    /// It is constrained by address = TRUSTLAYER_FEE_RECEIVER.
    #[account(mut, address = TRUSTLAYER_FEE_RECEIVER @ ErrorCode::InvalidFeeReceiver)]
    pub fee_receiver: UncheckedAccount<'info>,

    #[account(
        mut,
        seeds = [
            b"escrow",
            initiator.key().as_ref(),
            deal_id.to_le_bytes().as_ref(),
            &[milestone_index]
        ],
        bump = escrow.bump,
        close = initiator,
        constraint = escrow.deal_id == deal_id @ ErrorCode::InvalidDealId,
        constraint = escrow.milestone_index == milestone_index @ ErrorCode::InvalidMilestone,
        constraint = escrow.initiator == initiator.key() @ ErrorCode::InvalidInitiator,
        constraint = escrow.buyer == buyer.key() @ ErrorCode::InvalidBuyer,
        constraint = escrow.seller == seller.key() @ ErrorCode::InvalidSeller,
        constraint = (escrow.asset_type == AssetType::Spl || escrow.asset_type == AssetType::Nft || escrow.asset_type == AssetType::Pnft) @ ErrorCode::InvalidAssetType,
        constraint = escrow.status == EscrowStatus::Disputed @ ErrorCode::EscrowNotDisputed,
        constraint = escrow.funded @ ErrorCode::EscrowNotFunded,
        constraint = escrow.total_locked > 0 @ ErrorCode::EscrowNotFunded,
        constraint = (
            (escrow.origin == EscrowOrigin::BuyerCreated && escrow.initiator == escrow.buyer) ||
            (escrow.origin == EscrowOrigin::SellerCreated && escrow.initiator == escrow.seller)
        ) @ ErrorCode::InvalidEscrowOrigin
    )]
    pub escrow: Account<'info, Escrow>,

    pub mint_account: InterfaceAccount<'info, Mint>,

    #[account(mut)]
    pub escrow_token_account: InterfaceAccount<'info, TokenAccount>,

    /// CHECK: Canonical seller ATA
    #[account(mut)]
    pub seller_token_account: UncheckedAccount<'info>,

    /// CHECK: Canonical TrustLayer ATA
    #[account(mut)]
    pub fee_token_account: UncheckedAccount<'info>,

    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

/// pNFT escrows: pass the 8 Token Metadata accounts as remaining_accounts (same order as `release_spl`).
pub fn admin_resolve_release_spl_handler<'info>(
    ctx: Context<'info, AdminResolveReleaseSpl<'info>>,
    _deal_id: u64,
    _milestone_index: u8,
    _initiator: Pubkey,
) -> Result<()> {
    let amount = ctx.accounts.escrow.amount;
    let settlement_fee = ctx.accounts.escrow.settlement_fee_amount;
    let total_locked = ctx.accounts.escrow.total_locked;
    let fee_payer = ctx.accounts.escrow.fee_payer;

    let is_nft = ctx.accounts.escrow.asset_type.is_nft_family();
    let expected_total = if is_nft {
        amount
    } else {
        match fee_payer {
            FeePayer::Funder => amount.checked_add(settlement_fee).ok_or(ErrorCode::MathOverflow)?,
            FeePayer::Receiver => amount,
        }
    };
    require!(total_locked == expected_total, ErrorCode::InsufficientEscrowBalance);
    if is_nft {
        let expected_sol_reserve = settlement_fee.checked_add(ctx.accounts.escrow.refund_fee_amount).ok_or(ErrorCode::MathOverflow)?;
        require!(ctx.accounts.escrow.sol_fee_locked == expected_sol_reserve, ErrorCode::InsufficientEscrowBalance);
    }

    // Receiver mode: seller gets amount - fee; Funder mode: seller gets full amount
    let seller_amount = if is_nft {
        amount
    } else {
        match fee_payer {
            FeePayer::Funder => amount,
            FeePayer::Receiver => amount.checked_sub(settlement_fee).ok_or(ErrorCode::MathOverflow)?,
        }
    };
    require!(seller_amount > 0 || settlement_fee == amount || is_nft, ErrorCode::InsufficientFeeFunds);

    require_keys_eq!(
        ctx.accounts.mint_account.key(),
        ctx.accounts.escrow.mint,
        ErrorCode::InvalidTokenMint
    );

    require_keys_eq!(
        ctx.accounts.token_program.key(),
        ctx.accounts.escrow.token_program,
        ErrorCode::InvalidTokenProgram
    );

    require!(
        ctx.accounts.escrow_token_account.amount >= total_locked,
        ErrorCode::InsufficientTokenBalance
    );

    let expected_seller_ata = get_associated_token_address_with_program_id(
        &ctx.accounts.seller.key(),
        &ctx.accounts.mint_account.key(),
        &ctx.accounts.token_program.key(),
    );
    require_keys_eq!(
        ctx.accounts.seller_token_account.key(),
        expected_seller_ata,
        ErrorCode::InvalidTokenAccount
    );

    let expected_fee_ata = get_associated_token_address_with_program_id(
        &ctx.accounts.fee_receiver.key(),
        &ctx.accounts.mint_account.key(),
        &ctx.accounts.token_program.key(),
    );
    require_keys_eq!(
        ctx.accounts.fee_token_account.key(),
        expected_fee_ata,
        ErrorCode::InvalidTokenAccount
    );

    create_idempotent(CpiContext::new(
        ctx.accounts.associated_token_program.key(),
        CreateAta {
            payer: ctx.accounts.admin.to_account_info(),
            associated_token: ctx.accounts.seller_token_account.to_account_info(),
            authority: ctx.accounts.seller.to_account_info(),
            mint: ctx.accounts.mint_account.to_account_info(),
            system_program: ctx.accounts.system_program.to_account_info(),
            token_program: ctx.accounts.token_program.to_account_info(),
        },
    ))?;

    create_idempotent(CpiContext::new(
        ctx.accounts.associated_token_program.key(),
        CreateAta {
            payer: ctx.accounts.admin.to_account_info(),
            associated_token: ctx.accounts.fee_token_account.to_account_info(),
            authority: ctx.accounts.fee_receiver.to_account_info(),
            mint: ctx.accounts.mint_account.to_account_info(),
            system_program: ctx.accounts.system_program.to_account_info(),
            token_program: ctx.accounts.token_program.to_account_info(),
        },
    ))?;

    let signer_seeds: &[&[&[u8]]] = &[&[
        b"escrow",
        ctx.accounts.escrow.initiator.as_ref(),
        &ctx.accounts.escrow.deal_id.to_le_bytes(),
        &[ctx.accounts.escrow.milestone_index],
        &[ctx.accounts.escrow.bump],
    ]];

    let is_pnft = pnft::is_pnft(ctx.accounts.escrow.asset_type);
    if is_pnft {
        // Programmable NFTs cannot move with plain transfer_checked; use Token Metadata TransferV1.
        pnft::require_pnft_remaining_if_needed(
            ctx.accounts.escrow.asset_type,
            ctx.remaining_accounts,
        )?;
        pnft::transfer_pnft(
            seller_amount,
            false,
            signer_seeds,
            ctx.accounts.escrow_token_account.to_account_info(),
            ctx.accounts.mint_account.to_account_info(),
            ctx.accounts.seller_token_account.to_account_info(),
            ctx.accounts.seller.to_account_info(),
            ctx.accounts.escrow.to_account_info(),
            ctx.accounts.admin.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            ctx.accounts.token_program.to_account_info(),
            ctx.accounts.associated_token_program.to_account_info(),
            ctx.remaining_accounts,
        )?;
    } else {
        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.escrow_token_account.to_account_info(),
                    mint: ctx.accounts.mint_account.to_account_info(),
                    to: ctx.accounts.seller_token_account.to_account_info(),
                    authority: ctx.accounts.escrow.to_account_info(),
                },
            )
            .with_signer(signer_seeds),
            seller_amount,
            ctx.accounts.escrow.decimals,
        )?;
    }

    if settlement_fee > 0 {
        if is_nft {
            // NFT principal: platform fee is the SOL locked at fund time.
            let escrow_ai = ctx.accounts.escrow.to_account_info();
            let fee_ai = ctx.accounts.fee_receiver.to_account_info();
            **escrow_ai.try_borrow_mut_lamports()? -= settlement_fee;
            **fee_ai.try_borrow_mut_lamports()? += settlement_fee;
        } else {
            token_interface::transfer_checked(
                CpiContext::new(
                    ctx.accounts.token_program.key(),
                    TransferChecked {
                        from: ctx.accounts.escrow_token_account.to_account_info(),
                        mint: ctx.accounts.mint_account.to_account_info(),
                        to: ctx.accounts.fee_token_account.to_account_info(),
                        authority: ctx.accounts.escrow.to_account_info(),
                    },
                )
                .with_signer(signer_seeds),
                settlement_fee,
                ctx.accounts.escrow.decimals,
            )?;
        }
    }

    token_interface::close_account(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            CloseAccount {
                account: ctx.accounts.escrow_token_account.to_account_info(),
                destination: ctx.accounts.buyer.to_account_info(),
                authority: ctx.accounts.escrow.to_account_info(),
            },
        )
        .with_signer(signer_seeds),
    )?;

    ctx.accounts.escrow.status = EscrowStatus::Released;

    msg!("Admin resolved RELEASE (SPL)");
    msg!("Seller amount: {}", amount);
    msg!("Settlement fee: {}", settlement_fee);

    Ok(())
}