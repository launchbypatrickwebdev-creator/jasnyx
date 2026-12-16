/**
 * @trustlayer/partner-sdk — Partner API client (1-leg escrow + Ax).
 * Source-first; run `npm run typecheck` in this package.
 */

export type TrustLayerEnvironment = "test" | "live";

export type TrustLayerError = {
  error: {
    code: string;
    message: string;
    request_id: string;
    details?: Record<string, unknown>;
  };
};

export type TrustLayerClientOptions = {
  apiKey: string;
  baseUrl?: string;
  fetch?: typeof fetch;
};

/** Fungible assets accepted by Partner create (matches API registry). */
export type PartnerAssetCode =
  | "SOL"
  | "USDC"
  | "USDT"
  | "EURC"
  | "PYUSD"
  | "USDS"
  | "FDUSD";

export type SettlementAdapter =
  | "solana_escrow"
  | "solana_ax"
  | "ethereum_escrow"
  | "fiat";

export type AxLegInput = {
  leg_index?: 0 | 1;
  party_role?: "buyer" | "seller";
  asset_code: PartnerAssetCode;
  amount: string;
  mint?: string;
  valuation_usd?: string;
};

export type CreateDealInput = {
  external_id: string;
  title: string;
  description?: string;
  /** Required for 1-leg; for Ax may be omitted (server uses leg 0). */
  amount?: string;
  currency?: string;
  rail?: "crypto";
  chain?: "solana" | "ethereum";
  settlement_adapter?: SettlementAdapter;
  settlement?: SettlementAdapter;
  asset_code?: PartnerAssetCode;
  escrow_type?: "one_time" | "milestone";
  initiated_by?: "buyer" | "seller";
  buyer: { external_id: string };
  seller: { external_id: string };
  /** Required when settlement_adapter is solana_ax (exactly two legs). */
  legs?: AxLegInput[];
  milestones?: { index?: number; title?: string; amount: string }[];
  duration_seconds?: number;
  auto_finalize?: boolean;
  metadata?: Record<string, unknown>;
};

export type DealLeg = {
  leg_index: number;
  party_role: string | null;
  asset_code: string | null;
  asset_type?: string | null;
  amount: string;
  decimals?: number;
  fee_bps?: number | null;
  mint?: string | null;
};

export type DealSettlement = {
  milestone_index: number;
  status: string;
  funded: boolean;
  rail?: string;
  asset_code?: string | null;
  ax_leg_index?: number | null;
  blockchain?: {
    network?: string;
    transaction_signature?: string | null;
    escrow_pda?: string | null;
  };
};

export type Deal = {
  id: string;
  external_id: string | null;
  title: string;
  description: string | null;
  amount: string;
  currency: string | null;
  asset_code: string | null;
  rail: string;
  chain?: string | null;
  settlement_adapter?: string | null;
  status: string;
  escrow_type: string;
  agreed_deadline?: string | null;
  created_at: string;
  updated_at: string;
  milestones: unknown[];
  legs?: DealLeg[];
  settlements: DealSettlement[];
  buyer?: unknown;
  seller?: unknown;
  actions?: Record<string, string>;
};

export type DealPage = {
  data: Deal[];
  next_cursor: string | null;
  has_more: boolean;
  request_id: string;
  environment: TrustLayerEnvironment;
};

export type CryptoSessionAction =
  | "deposit"
  | "release"
  | "cancel"
  | "cancel_unfunded"
  | "fund"
  | "open_dispute";

export type CreateCryptoSessionInput = {
  deal_id: string;
  action: CryptoSessionAction;
  milestone_index?: number;
  /** Required for action=fund on solana_ax (0 = buyer leg, 1 = seller leg). */
  leg_index?: 0 | 1;
  actor_external_id?: string;
};

export type CryptoSession = {
  session_id: string | null;
  action: string;
  deal_id: string;
  milestone_index: number;
  leg_index?: number | null;
  role: "buyer" | "seller";
  expires_at: string;
  url: string;
};

export class TrustLayerApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public requestId?: string,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "TrustLayerApiError";
  }
}

export class TrustLayerClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetcher: typeof fetch;

  constructor(options: TrustLayerClientOptions) {
    if (!options.apiKey) throw new Error("apiKey is required");
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl || "https://YOUR_TRUSTLAYER_HOST/api/v1").replace(
      /\/$/,
      ""
    );
    this.fetcher = options.fetch || fetch;
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    idempotencyKey?: string
  ): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${this.apiKey}`);
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    if (idempotencyKey) headers.set("Idempotency-Key", idempotencyKey);
    const res = await this.fetcher(`${this.baseUrl}${path}`, {
      ...init,
      headers,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = (body as TrustLayerError)?.error;
      throw new TrustLayerApiError(
        res.status,
        err?.code || "UNKNOWN",
        err?.message || res.statusText,
        err?.request_id,
        err?.details
      );
    }
    return body as T;
  }

  listDeals(options: {
    limit?: number;
    cursor?: string;
    search?: string;
    status?: string;
  } = {}) {
    const q = new URLSearchParams();
    if (options.limit) q.set("limit", String(options.limit));
    if (options.cursor) q.set("cursor", options.cursor);
    if (options.search) q.set("search", options.search);
    if (options.status) q.set("status", options.status);
    const query = q.toString();
    return this.request<DealPage>(`/deals${query ? `?${query}` : ""}`);
  }

  getDeal(idOrExternalId: string) {
    return this.request<{
      data: Deal;
      request_id: string;
      environment: TrustLayerEnvironment;
    }>(`/deals/${encodeURIComponent(idOrExternalId)}`);
  }

  createDeal(input: CreateDealInput, idempotencyKey: string) {
    if (!idempotencyKey)
      throw new Error("A unique idempotencyKey is required for createDeal");
    if (input.settlement_adapter === "solana_ax") {
      if (!input.legs || input.legs.length !== 2) {
        throw new Error(
          "solana_ax requires legs with exactly two entries (leg_index 0 and 1)."
        );
      }
    }
    return this.request<{
      data: Deal;
      request_id: string;
      environment: TrustLayerEnvironment;
    }>("/deals", { method: "POST", body: JSON.stringify(input) }, idempotencyKey);
  }

  /** Convenience: Ax create with two fungible legs. */
  createAxDeal(
    input: Omit<CreateDealInput, "settlement_adapter" | "legs" | "amount" | "asset_code"> & {
      leg_a: AxLegInput;
      leg_b: AxLegInput;
    },
    idempotencyKey: string
  ) {
    return this.createDeal(
      {
        ...input,
        settlement_adapter: "solana_ax",
        amount: input.leg_a.amount,
        asset_code: input.leg_a.asset_code,
        legs: [
          { ...input.leg_a, leg_index: 0, party_role: "buyer" },
          { ...input.leg_b, leg_index: 1, party_role: "seller" },
        ],
      },
      idempotencyKey
    );
  }

  finalizeDeal(id: string, idempotencyKey: string) {
    if (!idempotencyKey)
      throw new Error("A unique idempotencyKey is required for finalizeDeal");
    return this.request<{
      data: Deal;
      request_id: string;
      environment: TrustLayerEnvironment;
    }>(
      `/deals/${encodeURIComponent(id)}/finalize`,
      { method: "POST" },
      idempotencyKey
    );
  }

  createCryptoSession(input: CreateCryptoSessionInput, idempotencyKey: string) {
    if (!idempotencyKey)
      throw new Error(
        "A unique idempotencyKey is required for createCryptoSession"
      );
    if (input.action === "fund" && input.leg_index !== 0 && input.leg_index !== 1) {
      throw new Error("action=fund requires leg_index 0 or 1");
    }
    return this.request<{
      data: CryptoSession;
      request_id: string;
      environment: TrustLayerEnvironment;
    }>(
      "/crypto/sessions",
      { method: "POST", body: JSON.stringify(input) },
      idempotencyKey
    );
  }

  /** Ax: fund leg 0 (buyer) or leg 1 (seller). */
  fundAxLeg(
    dealId: string,
    legIndex: 0 | 1,
    idempotencyKey: string,
    actorExternalId?: string
  ) {
    return this.createCryptoSession(
      {
        deal_id: dealId,
        action: "fund",
        leg_index: legIndex,
        actor_external_id: actorExternalId,
      },
      idempotencyKey
    );
  }

  pollEvents(options: { cursor?: string; limit?: number } = {}) {
    const q = new URLSearchParams();
    if (options.cursor) q.set("cursor", options.cursor);
    if (options.limit) q.set("limit", String(options.limit));
    const query = q.toString();
    return this.request<{
      data: {
        id: string;
        type: string;
        deal_id: string;
        external_id: string | null;
        occurred_at: string;
        data: Record<string, unknown>;
      }[];
      next_cursor: string | null;
      request_id: string;
      environment: TrustLayerEnvironment;
    }>(`/events${query ? `?${query}` : ""}`);
  }

  linkUser(input: { external_user_id: string; trustlayer_user_id: string }) {
    return this.request<{
      data: {
        id: string;
        external_user_id: string;
        user_id: string;
        created_at: string;
      };
      request_id: string;
    }>("/users/link", { method: "POST", body: JSON.stringify(input) });
  }

  listWebhooks() {
    return this.request<{
      data: {
        id: string;
        url: string;
        environment: TrustLayerEnvironment;
        status: string;
        description: string | null;
        created_at: string;
      }[];
      request_id: string;
    }>("/webhooks");
  }

  registerWebhook(input: { url: string; description?: string }) {
    return this.request<{
      data: {
        id: string;
        url: string;
        environment: TrustLayerEnvironment;
        status: string;
        description: string | null;
        created_at: string;
        signing_secret: string;
        note: string;
      };
      request_id: string;
    }>("/webhooks", { method: "POST", body: JSON.stringify(input) });
  }
}
