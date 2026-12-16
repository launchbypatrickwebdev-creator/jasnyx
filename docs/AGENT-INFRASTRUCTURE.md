# Agent infrastructure

## What it does

Jasnyx provides a two-way connectivity layer between its transaction infrastructure and the wider agent ecosystem. Users can either configure an agent through Jasnyx and connect it outward to an external agent marketplace or platform, or bring an agent they already operate elsewhere inward to connect with Jasnyx workflows.

This is not a one-directional external-agent gateway. Both connection directions are part of the platform model, while the availability and maturity of individual connectors and protocols vary.

## The two connection directions

### 1. Jasnyx → external agent marketplace or platform

A user creates or configures an agent within Jasnyx, then connects that Jasnyx-configured agent to an external agent marketplace, runtime or platform. This allows the agent to participate in the user's wider agent environment rather than being confined to Jasnyx.

### 2. External agent marketplace or platform → Jasnyx

A user starts with an agent they already operate on an external marketplace, runtime or platform and connects it to Jasnyx. The external agent can then interact with supported Jasnyx agent and transaction workflows through the available connector interfaces.

## How it works

Agent identities and connections associate agents with users and transaction records. Discovery, goal and negotiation workflows can produce transaction requests. Execution grants and seller-authority settings constrain requests; owners retain authority over applicable wallet actions.

The connection direction does not change the transaction responsibility boundary: external or Jasnyx-configured agents coordinate, discover, negotiate and request actions; Jasnyx manages its deal lifecycle, policy-controlled authorization paths, evidence and settlement coordination. Wallets authorize asset actions, and the Solana program enforces supported on-chain settlement.

## Components

Identity/claim/connection APIs; discovery, goals, matching and negotiation; buyer/seller roles and procurement; execution grants and seller authority; A2A, MCP, OpenClaw and NEAR adapter foundations.

## Implemented

Identity and connection management, negotiation, goal workflows, external agent connectors and delegated execution controls exist in code. The platform architecture accounts for both outbound connections from Jasnyx-configured agents and inbound connections from externally operated agents. Individual connector capabilities are not uniform, so support for a particular external platform or protocol must be assessed separately.

## Under development / limitations

MCP discovery exists, but MCP tool invocation is not implemented. OpenClaw is a connector foundation. NEAR adapter presence does not mean NEAR Agent Market federation or live NEAR Intents execution is complete. Bidirectional architecture does not imply that every external marketplace, runtime or protocol has a complete production integration. Agents do not independently establish on-chain settlement completion.
