# Transaction infrastructure

## What it does
The transaction engine provides a shared record and lifecycle for agreements, participants, asset commitments, performance, evidence, dispute handling and settlement outcomes.

## How it works
A deal records participants and terms. One participant may commit an asset (one-leg escrow), or both participants may commit separate assets (two-leg Ax). The application tracks lifecycle and coordinates wallet-authorized actions with the Solana settlement program.

## Components
Deal/participant domain logic; agreement and asset-leg state; evidence and attachment workflows; delivery acceptance and disputes; transaction preparation, verification and reconciliation.

## Implemented
One-leg escrow and two-leg atomic exchange workflows are present and have been exercised end-to-end on Devnet. Ax models two asset legs and coordinates atomic settlement when required funding conditions are met.

## Under development / limitations
Devnet operation is not a mainnet-readiness claim. Production monitoring, deployment, independent security review and broader integration validation remain.
