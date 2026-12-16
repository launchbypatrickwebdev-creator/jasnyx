use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};

use crate::error::ErrorCode;
use crate::state::{AssetType, Escrow, EscrowOrigin, EscrowStatus, FeePayer};

#[derive(Accounts)]
#[instruction(deal_id: u64, milestone_index: u8)]
pub struct FundInvoice<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,

    /// CHECK: Validated against escrow.seller
    pub seller: UncheckedAccount<'info>,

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
        constraint = escrow.asset_type == AssetType::NativeSol @ ErrorCode::InvalidAssetType,
        constraint = escrow.status == EscrowStatus::Active @ ErrorCode::EscrowNotActive,
        constraint = !escrow.funded @ ErrorCode::EscrowAlreadyFunded
    )]
    pub escrow: Account<'info, Escrow>,

    pub system_program: Program<'info, System>,
}

pub fn fund_invoice_handler(ctx: Context<FundInvoice>, _deal_id: u64, _milestone_index: u8) -> Result<()> {
    let amount = ctx.accounts.escrow.amount;
    let fee = ctx.accounts.escrow.settlement_fee_amount;

    let total_locked = match ctx.accounts.escrow.fee_payer {
        FeePayer::Funder => amount.checked_add(fee).ok_or(ErrorCode::MathOverflow)?,
        FeePayer::Receiver => amount,
    };

    let cpi_accounts = Transfer {
        from: ctx.accounts.buyer.to_account_info(),
        to: ctx.accounts.escrow.to_account_info(),
    };

    let cpi_ctx = CpiContext::new(
        ctx.accounts.system_program.key(),
        cpi_accounts,
    );

    transfer(cpi_ctx, total_locked)?;

    ctx.accounts.escrow.total_locked = total_locked;
    ctx.accounts.escrow.funded = true;

    msg!("Invoice funded");
    msg!("Buyer: {}", ctx.accounts.buyer.key());
    msg!("Amount: {}", amount);
    msg!("Settlement fee: {}", fee);
    msg!("Total locked: {}", total_locked);

    Ok(())
}