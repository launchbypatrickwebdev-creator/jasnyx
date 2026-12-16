# `@trustlayer/partner-sdk`

Typed TypeScript client for the TrustLayer Partner API (one-leg escrow + **solana_ax**).

```ts
import { TrustLayerClient } from "@trustlayer/partner-sdk";

const client = new TrustLayerClient({
  apiKey: process.env.TRUSTLAYER_API_KEY!,
  baseUrl: process.env.TRUSTLAYER_API_BASE_URL, // e.g. https://dev.tlayer.site/api/v1
});

// One-leg escrow
const escrow = await client.createDeal(
  {
    external_id: "order_123",
    title: "Design project",
    amount: "25.00",
    rail: "crypto",
    asset_code: "USDC",
    settlement_adapter: "solana_escrow",
    buyer: { external_id: "buyer_1" },
    seller: { external_id: "seller_1" },
  },
  "order-123-create-v1"
);

// Atomic exchange (Ax)
const ax = await client.createAxDeal(
  {
    external_id: "ax_847",
    title: "USDC for SOL",
    buyer: { external_id: "buyer_1" },
    seller: { external_id: "seller_1" },
    leg_a: { asset_code: "USDC", amount: "100" },
    leg_b: { asset_code: "SOL", amount: "0.75" },
  },
  "ax-847-create-v1"
);

await client.finalizeDeal(ax.data.id, "ax-847-finalize-v1");

// Each party funds their leg (returns TrustLayer Web URL — partner never signs Solana)
const fundA = await client.fundAxLeg(ax.data.id, 0, "ax-847-fund-a-v1");
const fundB = await client.fundAxLeg(ax.data.id, 1, "ax-847-fund-b-v1");
console.log(fundA.data.url, fundB.data.url);
```

## Notes

- Unique **Idempotency-Key** per logical write; reuse only for exact retries.
- Keep API keys server-side.
- **Ax release / cancel_ax** are authority/admin only — not party Partner sessions.
- Party Ax actions: `fund` (+ `leg_index`), `cancel_unfunded`, `open_dispute`.
- `registerWebhook` returns the signing secret once.

## Test vs live vs Solana cluster

Partner API **test/live** isolates credentials, `partner_deals`, and webhooks.  
It does **not** by itself select Solana Devnet vs Mainnet. The process uses the app’s configured cluster (`NEXT_PUBLIC_SOLANA_CLUSTER` / RPC).

Until deals store an explicit network/program binding:

- Run **test** keys only against a **Devnet** deployment (e.g. `dev.tlayer.site`).
- Run **live** keys only against a **Mainnet** deployment.
- Do not assume a test key cannot touch Mainnet if the same app binary points at Mainnet RPC.

## Assets

`SOL | USDC | USDT | EURC | PYUSD | USDS | FDUSD` (fungible Partner v1).  
NFT Ax is product-side; not Partner v1.

## Scripts

```bash
npm run typecheck
npm run test:contract
```
