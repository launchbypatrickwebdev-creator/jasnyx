# Solana integration

## What it does
Connects Jasnyx transaction records to wallet-authorized on-chain escrow and atomic exchange operations.

## How it works
The application uses wallet adapters, derives program accounts, validates supported assets and prepares transactions for wallet authorization. It verifies transaction results/finality and reconciles application state. SPL-token handling and RPC/network configuration are included.

## Components
Wallet adapters (including Phantom and Solflare); Solana connection/network adapter; escrow and Ax account derivation; SPL token/mint validation; confirmation and reconciliation; `app/idl/trustlayer_escrow.json`.

## Implemented
Platform integration paths for escrow and Ax are included, along with the IDL interface reference. Anchor program source is maintained separately and is intentionally excluded.

## Under development / limitations
Current tested application flows are on Devnet; mainnet deployment is incomplete. This repository does not include Anchor source or claim an independent audit. Jupiter liquidity configuration targets Mainnet, not Devnet.
