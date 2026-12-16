import { timingSafeEqual } from "node:crypto";
import type {
  FiatMethodCoverage,
  FiatPayoutRequest,
  FiatRefundRequest,
  FiatSettlementProvider,
  FiatSettlementRequest,
  FiatSettlementResult,
} from "@/lib/settlement/providers";

const API_BASE = (process.env.FLUTTERWAVE_API_BASE_URL || "https://api.flutterwave.com/v3").replace(/\/$/, "");

/** Hard launch lock: do not open customer transactions until the owner explicitly authorizes launch after provider finalization. */
export function isFlutterwaveCustomerLaunchEnabled(): boolean {
  return false;
}

function assertFlutterwaveLaunchEnabled() {
  if (!isFlutterwaveCustomerLaunchEnabled()) {
    throw new Error("Flutterwave is configured as Jasnyx's first planned Bank provider, but customer transactions are not activated.");
  }
}

function secretKey() {
  const value = process.env.FLW_SECRET_KEY?.trim();
  if (!value) throw new Error("FLW_SECRET_KEY is not configured on the server.");
  return value;
}

async function flwRequest(path: string, init: RequestInit) {
  assertFlutterwaveLaunchEnabled();
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
    headers: {
      Authorization: `Bearer ${secretKey()}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(init.headers || {}),
    },
  });
  const body = await response.json().catch(() => null) as Record<string, any> | null;
  if (!response.ok || !body || body.status !== "success") {
    throw new Error(`Flutterwave request failed (${response.status}).`);
  }
  return body;
}

function methodOptions(method: FiatSettlementRequest["paymentMethod"]) {
  // Flutterwave is initially offered only under Jasnyx Bank. Card and Mobile Pay
  // remain independent Jasnyx categories and are not silently routed here.
  if (method !== "bank") throw new Error("Flutterwave is not currently registered for this Jasnyx payment-method category.");
  return "banktransfer, account";
}

export const flutterwaveProvider: FiatSettlementProvider = {
  name: "flutterwave",
  capability: {
    provider: "flutterwave",
    paymentMethods: ["bank"],
    currencies: ["NGN", "USD", "EUR", "GBP", "GHS", "KES", "MWK", "SLL", "TZS", "UGX", "XAF", "XOF", "ZAR", "ZMW", ],
    countries: ["NG", "US", "GB", "GH", "KE", "MW", "SL", "TZ", "UG", "CM", "CI", "SN", "ZA", "ZM", "AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK"],
    collectionCoverage: [
      { countryCode: "NG", currency: "NGN" },
      { countryCode: "GH", currency: "GHS" },
      { countryCode: "US", currency: "USD" },
      { countryCode: "GB", currency: "GBP" },
      ...["AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK"].map((countryCode) => ({ countryCode, currency: "EUR" })),
    ],
    methodCoverage: [
      { paymentMethod: "bank", countryCode: "NG", currency: "NGN", operations: ["collection", "payout", "refund"] },
      { paymentMethod: "bank", countryCode: "GH", currency: "GHS", operations: ["collection", "payout", "refund"] },
      { paymentMethod: "bank", countryCode: "US", currency: "USD", operations: ["collection", "payout", "refund"] },
      { paymentMethod: "bank", countryCode: "GB", currency: "GBP", operations: ["collection", "payout", "refund"] },
      ...["AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK"].map((countryCode) => ({ paymentMethod: "bank" as const, countryCode, currency: "EUR", operations: ["collection", "payout", "refund"] as Array<"collection" | "payout" | "refund"> })),
      { paymentMethod: "bank", countryCode: "NG", currency: "USD", operations: ["payout"] },
      { paymentMethod: "bank", countryCode: "KE", currency: "KES", operations: ["payout"] },
      { paymentMethod: "bank", countryCode: "MW", currency: "MWK", operations: ["payout"] },
      { paymentMethod: "bank", countryCode: "SL", currency: "SLL", operations: ["payout"] },
      { paymentMethod: "bank", countryCode: "TZ", currency: "TZS", operations: ["payout"] },
      { paymentMethod: "bank", countryCode: "UG", currency: "UGX", operations: ["payout"] },
      { paymentMethod: "bank", countryCode: "CM", currency: "XAF", operations: ["payout"] },
      { paymentMethod: "bank", countryCode: "CI", currency: "XOF", operations: ["payout"] },
      { paymentMethod: "bank", countryCode: "SN", currency: "XOF", operations: ["payout"] },
      { paymentMethod: "bank", countryCode: "ZA", currency: "ZAR", operations: ["payout"] },
      { paymentMethod: "bank", countryCode: "ZM", currency: "ZMW", operations: ["payout"] },
    ].map((coverage): FiatMethodCoverage => ({
      ...coverage,
      paymentMethod: coverage.paymentMethod as FiatMethodCoverage["paymentMethod"],
      countryCode: coverage.countryCode,
      currency: coverage.currency,
      operations: coverage.operations as FiatMethodCoverage["operations"],
      providerProduct: "pending_provider_confirmation",
      permissionsVerified: false,
    })),
    payoutCoverage: [
      { countryCode: "NG", currency: "NGN" }, { countryCode: "NG", currency: "USD" },
      { countryCode: "US", currency: "USD" }, { countryCode: "GB", currency: "GBP" },
      ...["AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK"].map((countryCode) => ({ countryCode, currency: "EUR" })), { countryCode: "GH", currency: "GHS" },
      { countryCode: "KE", currency: "KES" }, { countryCode: "MW", currency: "MWK" },
      { countryCode: "SL", currency: "SLL" }, { countryCode: "TZ", currency: "TZS" },
      { countryCode: "UG", currency: "UGX" }, { countryCode: "CM", currency: "XAF" },
      { countryCode: "CI", currency: "XOF" }, { countryCode: "SN", currency: "XOF" },
      { countryCode: "ZA", currency: "ZAR" }, { countryCode: "ZM", currency: "ZMW" },
    ],
    collections: true,
    payouts: true,
    refunds: true,
    customerLaunchEnabled: isFlutterwaveCustomerLaunchEnabled(),
    status: "review_required",
  },
  async createCollection(input: FiatSettlementRequest): Promise<FiatSettlementResult> {
    const result = await flwRequest("/payments", {
      method: "POST",
      body: JSON.stringify({
        tx_ref: input.reference,
        amount: Number(input.amount),
        currency: input.currency.toUpperCase(),
        redirect_url: input.returnUrl,
        payment_options: methodOptions(input.paymentMethod),
        customer: {
          email: input.customer.email,
          name: input.customer.name,
          phonenumber: input.customer.phoneNumber,
        },
        customizations: { title: "Jasnyx", description: input.narration || "Jasnyx transaction payment" },
        meta: { deal_id: input.dealId, ...(input.metadata || {}) },
      }),
    });
    const data = result.data || {};
    if (!data.link) throw new Error("Flutterwave did not return a checkout link.");
    return { provider: "flutterwave", providerReference: input.reference, providerTransactionId: data.id ? String(data.id) : undefined, status: "pending", checkoutUrl: String(data.link), raw: result };
  },
  async createPayout(input: FiatPayoutRequest): Promise<FiatSettlementResult> {
    if (input.paymentMethod !== "bank") throw new Error("Flutterwave is currently registered only as a Bank provider.");
    const result = await flwRequest("/transfers", {
      method: "POST",
      body: JSON.stringify({
        account_bank: input.beneficiary.bankCode,
        account_number: input.beneficiary.accountNumber,
        amount: Number(input.amount),
        currency: input.currency.toUpperCase(),
        reference: input.reference,
        narration: input.narration || `Jasnyx payout ${input.dealId}`,
        beneficiary_name: input.beneficiary.name,
        meta: { deal_id: input.dealId, ...(input.metadata || {}) },
      }),
    });
    const data = result.data || {};
    return { provider: "flutterwave", providerReference: String(data.reference || input.reference), providerTransactionId: data.id ? String(data.id) : undefined, status: mapStatus(data.status), raw: result };
  },
  async createRefund(input: FiatRefundRequest): Promise<FiatSettlementResult> {
    const result = await flwRequest(`/transactions/${encodeURIComponent(input.providerTransactionId)}/refund`, {
      method: "POST",
      body: JSON.stringify(input.amount ? { amount: Number(input.amount) } : {}),
    });
    const data = result.data || {};
    return { provider: "flutterwave", providerReference: input.reference, providerTransactionId: data.id ? String(data.id) : input.providerTransactionId, status: mapStatus(data.status || "pending"), raw: result };
  },
  async getStatus(input): Promise<FiatSettlementResult> {
    if (!input.providerTransactionId) throw new Error("Flutterwave status verification requires its transaction ID; a merchant reference alone is not sufficient.");
    const path = input.operation === "payout"
      ? `/transfers/${encodeURIComponent(input.providerTransactionId)}`
      : `/transactions/${encodeURIComponent(input.providerTransactionId)}/verify`;
    const result = await flwRequest(path, { method: "GET" });
    const data = result.data || {};
    return {
      provider: "flutterwave",
      providerReference: String(data.tx_ref || data.reference || input.providerReference),
      providerTransactionId: String(data.id || input.providerTransactionId),
      status: mapStatus(data.status),
      raw: result,
    };
  },
  async verifyCollection(input): Promise<import("@/lib/settlement/providers").FiatVerificationResult> {
    const result = await this.getStatus({ operation: "collection", providerReference: input.expectedReference, providerTransactionId: input.providerTransactionId });
    const data = (result.raw as any)?.data || {};
    const amountMatches = Number(data.amount) === Number(input.expectedAmount);
    const referenceMatches = String(data.tx_ref || "") === input.expectedReference;
    const currencyMatches = String(data.currency || "").toUpperCase() === input.expectedCurrency.toUpperCase();
    const verified = result.status === "successful" && amountMatches && referenceMatches && currencyMatches;
    return { verified, status: result.status, reason: verified ? null : "Provider status, reference, amount or currency did not match the expected collection.", result };
  },
  async verifyPayout(input): Promise<import("@/lib/settlement/providers").FiatVerificationResult> {
    const result = await this.getStatus({ operation: "payout", providerReference: input.expectedReference, providerTransactionId: input.providerTransactionId });
    const data = (result.raw as any)?.data || {};
    const amountMatches = Number(data.amount) === Number(input.expectedAmount);
    const referenceMatches = String(data.reference || "") === input.expectedReference;
    const currencyMatches = String(data.currency || "").toUpperCase() === input.expectedCurrency.toUpperCase();
    const verified = result.status === "successful" && amountMatches && referenceMatches && currencyMatches;
    return { verified, status: result.status, reason: verified ? null : "Provider status, reference, amount or currency did not match the expected payout.", result };
  },
  async verifyWebhook(headers: Headers): Promise<boolean> {
    const expected = process.env.FLW_SECRET_HASH?.trim();
    const supplied = headers.get("verif-hash")?.trim();
    if (!expected || !supplied) return false;
    const a = Buffer.from(expected, "utf8");
    const b = Buffer.from(supplied, "utf8");
    return a.length === b.length && timingSafeEqual(a, b);
  },
};

function mapStatus(value: unknown): FiatSettlementResult["status"] {
  const status = String(value || "").toLowerCase();
  if (["successful", "success", "completed"].includes(status)) return "successful";
  if (["failed", "error"].includes(status)) return "failed";
  if (["cancelled", "canceled"].includes(status)) return "cancelled";
  if (["refunded", "refund"].includes(status)) return "refunded";
  if (["pending", "queued", "processing", "new"].includes(status)) return "pending";
  return "unknown";
}
