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
use crate::state::{AssetType, Escrow, EscrowOrigin, EscrowStatus};

#[derive(Accounts)]
#[instruction(deal_id: u64, milestone_index: u8, initiator: Pubkey)]
pub struct AdminResolveRefundSpl<'info> {
    #[account(
        mut,
        address = TRUSTLAYER_ADMIN @ ErrorCode::UnauthorizedAdmin
    )]
    pub admin: Signer<'info>,

    /// CHECK: Buyer receives tokens and rent.
    #[account(mut)]
    pub buyer: UncheckedAccount<'info>,

    /// CHECK: Validated against escrow.initiator; receives PDA rent on close.
    #[account(mut)]
    pub initiator: UncheckedAccount<'info>,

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
        constraint = (escrow.asset_type == AssetType::Spl || escrow.asset_type == AssetType::Nft || escrow.asset_type == AssetType::Pnft) @ ErrorCode::InvalidAssetType,
        constraint = escrow.status == EscrowStatus::Disputed @ ErrorCode::EscrowNotDisputed,
        constraint = escrow.funded @ ErrorCode::EscrowNotFunded,
        constraint = escrow.total_locked > 0 @ ErrorCode::EscrowNotFunded,
        constraint = (
            (escrow.origin == EscrowOrigin::BuyerCreated && escrow.initiator == escrow.buyer) ||
            (escrow.origin == EscrowOrigin::SellerCreated && escrow.initiator == escrow.seller)
        ) @ ErrorCode::InvalidEscrowOrigin,
    )]
    pub escrow: Account<'info, Escrow>,

    pub mint_account: InterfaceAccount<'info, Mint>,

    #[account(mut)]
    pub escrow_token_account: InterfaceAccount<'info, TokenAccount>,

    /// CHECK: Buyer's canonical ATA
    #[account(mut)]
    pub buyer_token_account: UncheckedAccount<'info>,

    /// CHECK: TrustLayer canonical ATA
    #[account(mut)]
    pub fee_token_account: UncheckedAccount<'info>,

    pub token_program: Interface<'info, TokenInterface>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

/// pNFT escrows: pass the 8 Token Metadata accounts as remaining_accounts (same order as `cancel_spl`).
pub fn admin_resolve_refund_spl_handler<'info>(
    ctx: Context<'info, AdminResolveRefundSpl<'info>>,
    _deal_id: u64,
    _milestone_index: u8,
    _initiator: Pubkey,
) -> Result<()> {
    let total_locked = ctx.accounts.escrow.total_locked;
    let is_nft = ctx.accounts.escrow.asset_type.is_nft_family();
    let refund_fee = if is_nft { 0 } else { ctx.accounts.escrow.refund_fee_amount };
    let nft_refund_fee = if is_nft { ctx.accounts.escrow.refund_fee_amount } else { 0 };

    require!(total_locked >= refund_fee, ErrorCode::InsufficientFeeFunds);
    if is_nft {
        let expected_sol_reserve = ctx.accounts.escrow.settlement_fee_amount.checked_add(ctx.accounts.escrow.refund_fee_amount).ok_or(ErrorCode::MathOverflow)?;
        require!(ctx.accounts.escrow.sol_fee_locked == expected_sol_reserve, ErrorCode::InsufficientEscrowBalance);
    }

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

    let expected_buyer_ata = get_associated_token_address_with_program_id(
        &ctx.accounts.buyer.key(),
        &ctx.accounts.mint_account.key(),
        &ctx.accounts.token_program.key(),
    );
    require_keys_eq!(
        ctx.accounts.buyer_token_account.key(),
        expected_buyer_ata,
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
            associated_token: ctx.accounts.buyer_token_account.to_account_info(),
            authority: ctx.accounts.buyer.to_account_info(),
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

    let buyer_refund = total_locked
        .checked_sub(refund_fee)
        .ok_or(ErrorCode::MathOverflow)?;

    let signer_seeds: &[&[&[u8]]] = &[&[
        b"escrow",
        ctx.accounts.escrow.initiator.as_ref(),
        &ctx.accounts.escrow.deal_id.to_le_bytes(),
        &[ctx.accounts.escrow.milestone_index],
        &[ctx.accounts.escrow.bump],
    ]];

    let is_pnft = pnft::is_pnft(ctx.accounts.escrow.asset_type);

    if is_pnft {
        // A pNFT escrow holds exactly 1 token and never carries a token-denominated refund fee.
        require!(refund_fee == 0, ErrorCode::InvalidAssetType);
        pnft::require_pnft_remaining_if_needed(
            ctx.accounts.escrow.asset_type,
            ctx.remaining_accounts,
        )?;
        pnft::transfer_pnft(
            buyer_refund,
            false,
            signer_seeds,
            ctx.accounts.escrow_token_account.to_account_info(),
            ctx.accounts.mint_account.to_account_info(),
            ctx.accounts.buyer_token_account.to_account_info(),
            ctx.accounts.buyer.to_account_info(),
            ctx.accounts.escrow.to_account_info(),
            ctx.accounts.admin.to_account_info(),
            ctx.accounts.system_program.to_account_info(),
            ctx.accounts.token_program.to_account_info(),
            ctx.accounts.associated_token_program.to_account_info(),
            ctx.remaining_accounts,
        )?;
    } else {
        if refund_fee > 0 {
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
                refund_fee,
                ctx.accounts.escrow.decimals,
            )?;
        }

        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.escrow_token_account.to_account_info(),
                    mint: ctx.accounts.mint_account.to_account_info(),
                    to: ctx.accounts.buyer_token_account.to_account_info(),
                    authority: ctx.accounts.escrow.to_account_info(),
                },
            )
            .with_signer(signer_seeds),
            buyer_refund,
            ctx.accounts.escrow.decimals,
        )?;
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

    // NFT/pNFT refund fees are paid from the SOL reserve, not from the one-unit NFT token amount.
    if nft_refund_fee > 0 {
        require!(ctx.accounts.escrow.sol_fee_locked >= nft_refund_fee, ErrorCode::InsufficientFeeFunds);
        **ctx.accounts.escrow.to_account_info().try_borrow_mut_lamports()? -= nft_refund_fee;
        **ctx.accounts.fee_receiver.to_account_info().try_borrow_mut_lamports()? += nft_refund_fee;
        ctx.accounts.escrow.sol_fee_locked = ctx.accounts.escrow.sol_fee_locked.checked_sub(nft_refund_fee).ok_or(ErrorCode::MathOverflow)?;
    }

    ctx.accounts.escrow.status = EscrowStatus::Refunded;

    msg!("Admin resolved REFUND (SPL)");
    msg!("Buyer refund: {}", buyer_refund);
    msg!("Refund fee: {}", refund_fee);

    Ok(())
}