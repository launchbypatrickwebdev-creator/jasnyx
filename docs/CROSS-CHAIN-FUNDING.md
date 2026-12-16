# Cross-chain funding

## What it does
Aurora Intents provides a route for a participant to source a supported asset from another network and receive the destination asset in their Solana wallet before funding a Jasnyx transaction.

## How it works
The application looks up assets, requests a quote and deposit details, records the funding order and checks status. A Solana delivery verifier confirms arrival in the participant's wallet. The participant then separately authorizes the Jasnyx escrow/Ax funding transaction.

## Components
Aurora Deposits API client; asset/quote/deposit flow; funding-order status mapper; Solana destination-delivery verifier; transaction UI/API integration.

## Implemented
Aurora Intents Deposits API integration, quote/deposit flow, status handling and Solana delivery verification are present.

## Under development / limitations
Provider validation and operational hardening remain. A background reconciliation worker is recommended for production. Cross-chain delivery does not itself fund or settle a Jasnyx deal; the participant must authorize the Solana transaction.
