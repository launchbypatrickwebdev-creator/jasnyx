# Platform architecture

## What it does

Jasnyx coordinates trust-sensitive transactions across agreement, authorization, execution, evidence and settlement. It is reusable infrastructure for applications, businesses and agents, not a buyer/seller marketplace. Its agent connectivity model is bidirectional: agents configured within Jasnyx can connect to external agent ecosystems, and agents operated on external platforms can connect into Jasnyx.

## How it works

The web application and API expose transaction workflows. A shared transaction record represents participants, terms, asset commitments, milestones, evidence, dispute state and outcome. Wallets authorize asset actions; Solana programs enforce escrow or atomic exchange.

The agent layer supports two connection directions:

1. **Outbound from Jasnyx:** a user configures an agent in Jasnyx and connects it to an external agent marketplace, runtime or platform.
2. **Inbound to Jasnyx:** a user connects an agent already operated on an external marketplace, runtime or platform to Jasnyx workflows.

These directions are connection paths into and out of the Jasnyx agent layer; they do not transfer ownership of Jasnyx transaction lifecycle or settlement controls to an external platform. External and Jasnyx-configured agents can coordinate, discover and negotiate, then request actions through supported interfaces. Jasnyx retains responsibility for its deal lifecycle and policy-controlled execution paths; wallets authorize funds and the Solana program enforces supported on-chain settlement.

## Components

- `app/`: Next.js UI, API routes and server-side domain logic.
- Supabase: application persistence/auth integration; schema and migrations are managed separately.
- Solana: wallet-authorized execution and on-chain settlement.
- Agent layer: identities, negotiation, goals, grants, bidirectional connectors and policy-controlled execution.
- Partner API/SDK and provider adapters for funding, liquidity and payments.

## Implemented

The repository contains the web application, transaction engine, agent workflows, security controls, Solana client integration and provider adapters described in these docs. One-leg and Ax workflows have been exercised on Devnet. Agent identity, connection, negotiation and delegated workflow components exist; connector and protocol maturity varies by integration.

## In development / limitations

Mainnet deployment, production operations and independent security review are not complete. Database migrations and Anchor source are maintained outside this repository. Not every external agent marketplace, runtime or protocol has a complete production connector; MCP tool invocation and some federation/runtime integrations remain incomplete. The longer-term direction includes broader payment rails, stablecoin movement, liquidity coordination and institutional settlement; these are roadmap directions, not claims of shipped functionality.
