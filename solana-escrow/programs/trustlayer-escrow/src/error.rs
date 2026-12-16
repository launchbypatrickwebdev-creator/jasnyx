use anchor_lang::prelude::*;

#[error_code]
pub enum ErrorCode {
    #[msg("Invalid amount")]
    InvalidAmount,
    #[msg("Invalid deadline")]
    InvalidDeadline,
    #[msg("Deadline is too soon")]
    DeadlineTooSoon,
    #[msg("Invalid settlement fee")]
    InvalidSettlementFee,
    #[msg("Invalid refund fee")]
    InvalidRefundFee,
    #[msg("Invalid cancellation fee")]
    InvalidCancellationFee,
    #[msg("Escrow is not active")]
    EscrowNotActive,
    #[msg("Escrow is not funded")]
    EscrowNotFunded,
    #[msg("Escrow is already funded")]
    EscrowAlreadyFunded,
    #[msg("Invalid deal ID")]
    InvalidDealId,
    #[msg("Invalid initiator account")]
    InvalidInitiator,
    #[msg("Invalid buyer account")]
    InvalidBuyer,
    #[msg("Invalid seller account")]
    InvalidSeller,
    #[msg("Invalid escrow origin")]
    InvalidEscrowOrigin,
    #[msg("Deadline has not been reached yet")]
    DeadlineNotReached,
    #[msg("Invalid TrustLayer fee receiver")]
    InvalidFeeReceiver,
    #[msg("Arithmetic overflow")]
    MathOverflow,
    #[msg("Escrow does not contain enough locked funds")]
    InsufficientEscrowBalance,
    #[msg("Escrow does not contain enough funds to cover the TrustLayer fee")]
    InsufficientFeeFunds,
    #[msg("Invalid asset type")]
    InvalidAssetType,
    #[msg("Unsupported SPL mint")]
    UnsupportedMint,
    #[msg("Invalid token program")]
    InvalidTokenProgram,
    #[msg("Invalid token mint")]
    InvalidTokenMint,
    #[msg("Invalid token decimals")]
    InvalidTokenDecimals,
    #[msg("Invalid token account")]
    InvalidTokenAccount,
    #[msg("Invalid token account owner")]
    InvalidTokenAccountOwner,
    #[msg("Invalid escrow token account")]
    InvalidEscrowTokenAccount,
    #[msg("Insufficient token balance")]
    InsufficientTokenBalance,
    #[msg("Missing SPL mint account")]
    MissingMintAccount,
    #[msg("Missing token program")]
    MissingTokenProgram,
    #[msg("Missing buyer token account")]
    MissingBuyerTokenAccount,
    #[msg("Missing seller token account")]
    MissingSellerTokenAccount,
    #[msg("Missing escrow token account")]
    MissingEscrowTokenAccount,
    #[msg("Missing TrustLayer fee token account")]
    MissingFeeTokenAccount,
    #[msg("Missing associated token program")]
    MissingAssociatedTokenProgram,
    #[msg("Token transfer failed")]
    TokenTransferFailed,
    #[msg("Token account close failed")]
    TokenAccountCloseFailed,

    #[msg("Escrow is disputed — release and cancel are frozen")]
    EscrowDisputed,
    #[msg("Escrow is not in disputed state")]
    EscrowNotDisputed,
    #[msg("Only the buyer or seller may open a dispute")]
    UnauthorizedDisputeOpener,
    #[msg("Unauthorized TrustLayer admin")]
    UnauthorizedAdmin,
    #[msg("Dispute can only be opened on a funded active escrow")]
    DisputeNotAllowed,

    #[msg("Invalid milestone index or count")]
    InvalidMilestone,
    #[msg("Ax swap is not active")]
    AxNotActive,
    #[msg("Ax leg is already funded")]
    AxLegAlreadyFunded,
    #[msg("Ax leg is not funded")]
    AxLegNotFunded,
    #[msg("Both Ax legs must be funded to release")]
    AxLegsNotFullyFunded,
    #[msg("Ax release window has expired")]
    AxExpired,
    #[msg("Ax release is not yet allowed")]
    AxTooEarly,
    #[msg("Unauthorized Ax release signer")]
    AxUnauthorizedRelease,
    #[msg("Unauthorized Ax cancel signer")]
    AxUnauthorizedCancel,
    #[msg("Unauthorized Ax reclaim signer")]
    AxUnauthorizedReclaim,
    #[msg("Invalid Ax leg")]
    AxInvalidLeg,
    #[msg("Invalid Ax release mode or authority")]
    AxInvalidReleaseMode,
    #[msg("Ax mints must differ when both fungible")]
    AxMintsMustDiffer,
    #[msg("Invalid Ax party")]
    AxInvalidParty,
    #[msg("Invalid fee payer")]
    InvalidFeePayer,
    #[msg("NFT amount must be 1")]
    InvalidNftAmount,
    #[msg("Fee cannot be taken from an NFT leg")]
    FeeFromNftNotAllowed,
    #[msg("cNFT operations require Bubblegum remaining accounts / adapter")]
    CnftRequiresBubblegum,
    #[msg("pNFT transfer requires token record / authorization accounts")]
    PnftRequiresAuthAccounts,
    #[msg("Unsupported asset type for this instruction path")]
    UnsupportedAssetTypeForPath,
    #[msg("Invalid fee source leg")]
    InvalidFeeSourceLeg,
    #[msg("NFT mint must have 0 decimals and supply 1")]
    InvalidNftMint,
    #[msg("Platform fee exceeds the allowed ceiling")]
    FeeExceedsCap,

    // New errors are appended to preserve existing on-chain error-code numbers.
    #[msg("Ax deal is not in disputed state")]
    AxNotDisputed,
    #[msg("Use create_ax_split; legacy single-fee Ax creation is disabled")]
    UseCreateAxSplit,
    #[msg("Use cancel_unfunded to close a draft and return rent to its initiator")]
    UseCancelUnfunded,
    #[msg("Party release is no longer allowed after the deal deadline")]
    PartyReleaseExpired,
    #[msg("Ax dispute is not stale yet; only admin may resolve")]
    DisputeNotStale,
    #[msg("Fee below on-chain minimum for this asset")]
    FeeBelowMinimum,
    #[msg("Native SOL amount below minimum principal")]
    SolPrincipalTooSmall,
    #[msg("NFT mint must use the classic Token program this wave")]
    NftRequiresClassicToken,
}
