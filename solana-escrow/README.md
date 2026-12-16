# Jasnyx Solana Escrow Program

Solana Anchor program source for Jasnyx one-leg escrow and two-leg atomic exchange (Ax).

## Included capabilities

- Buyer-created SOL/SPL-token escrow
- Seller-created invoice and funding flows
- Milestone-aware escrow state
- Release, cancellation, refund and dispute paths
- Administrative dispute-resolution instructions
- Two-leg atomic exchange creation, per-leg funding, release, reclaim and cancellation
- NFT / programmable-NFT-related instruction code and asset validation
- Anchor IDL and Rust source

## Current deployment status

This source snapshot identifies the existing program as a **Devnet** deployment. It is not a Mainnet deployment, and this package does not claim that the code has passed an independent security audit or is production-ready. The compiled Devnet binary is intentionally excluded; build from the reviewed source when preparing a deployment.

- Existing program ID: `99bimYMBRnPkLjFS8CTVy2aUUyoWNC9rLXpaLqUWr7Lb`
- Configured cluster: Devnet
- Build: `anchor build`
- Test command configured in Anchor: `cargo test` (no dedicated test source files were present in the supplied archive)

## Before Mainnet

1. Complete independent review of the Rust/Anchor program and its interaction with the Jasnyx platform.
2. Resolve and independently verify all critical/high findings.
3. Verify Mainnet mint allowlists, token-program compatibility, fee receivers, admin authorities and account constraints.
4. Build from the exact reviewed source and verify the resulting artifact/IDL.
5. Deploy using a dedicated, secured deployment authority and verify the deployed program and upgrade authority.

## Security and secrets

Never commit wallet keypairs, seed phrases, private keys, `.env` files or RPC credentials. Configure your local wallet path in `Anchor.toml` or through your deployment environment.
