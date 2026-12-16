# Liquidity infrastructure

## What it does
Provides a provider-oriented interface for swap quotes and wallet-authorized asset swaps, currently with a Jupiter adapter for Solana.

## How it works
Quotes are normalized and checked for amount, slippage and expiry. Execution preparation produces a transaction for wallet authorization. The integration verifies finalization and reconciles output amounts and financial events.

## Components
Provider registry/router; Jupiter adapter; integer-safe amount and quote validation; swap preparation/execution; finalized transaction verification and output reconciliation.

## Implemented
Quote retrieval, normalization, validation, transaction preparation and post-swap verification/reconciliation paths exist.

## Under development / limitations
The configured Jupiter adapter targets Solana Mainnet, not Devnet. A completed swap is separate from escrow/Ax funding and does not complete a Jasnyx deal. Provider availability and supported tokens depend on configuration.
