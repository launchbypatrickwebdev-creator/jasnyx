import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import type { FiatOperation, FiatPaymentMethod, FiatProvider, FiatProviderStatus, FiatSettlementResult } from "@/lib/settlement/providers";
import { recordFinancialEvent } from "@/lib/network/financial-events";
import { getFiatCurrency } from "@/lib/settlement/currencies";

const normalizeAmount = (value: unknown) => {
  const [whole, fraction = ""] = String(value).split(".");
  return `${whole.replace(/^0+(?=\d)/, "")}.${fraction.replace(/0+$/, "")}`.replace(/\.$/, "");
};

export async function createFiatAttempt(input: {
  dealId: string; provider: FiatProvider; operation: FiatOperation; paymentMethod: FiatPaymentMethod;
  countryCode: string; currency: string; amount: string; idempotencyKey: string; reference: string;
}) {
  if (!input.idempotencyKey || input.idempotencyKey.length < 8 || input.idempotencyKey.length > 255) throw new Error("A stable 8–255 character fiat idempotency key is required.");
  if (!input.reference || input.reference.length > 255) throw new Error("A valid provider reference is required.");
  if (!/^[A-Z]{2}$/.test(input.countryCode.toUpperCase()) || !/^[A-Z]{3}$/.test(input.currency.toUpperCase())) throw new Error("Fiat country and currency codes must be ISO-style codes.");
  const currency = getFiatCurrency(input.currency);
  if (!currency) throw new Error(`Currency ${input.currency} is not in the Jasnyx fiat currency registry.`);
  if (!currency.enabled || !currency.countryCodes.includes(input.countryCode.toUpperCase())) throw new Error(`Currency ${currency.code} is not enabled for ${input.countryCode.toUpperCase()}.`);
  const fractionDigits = input.amount.split(".")[1]?.length ?? 0;
  if (!/^\d+(\.\d{1,6})?$/.test(input.amount) || !/[1-9]/.test(input.amount) || fractionDigits > currency.minorUnits) throw new Error(`Fiat amount must be positive and use no more than ${currency.minorUnits} decimal places for ${currency.code}.`);
  const admin = createSupabaseAdminClient();
  const { data: existing, error: lookupError } = await (admin as any).from("fiat_settlement_attempts")
    .select("*").eq("provider", input.provider).eq("idempotency_key", input.idempotencyKey).maybeSingle();
  if (lookupError) throw new Error(`Fiat idempotency lookup failed: ${lookupError.message}`);
  if (existing) {
    if (existing.deal_id !== input.dealId || existing.operation !== input.operation || existing.payment_method !== input.paymentMethod || existing.country_code !== input.countryCode.toUpperCase() || existing.provider_reference !== input.reference || normalizeAmount(existing.amount) !== normalizeAmount(input.amount) || existing.currency !== input.currency.toUpperCase()) {
      throw new Error("Fiat idempotency key was already used for a different operation.");
    }
    return { attempt: existing, replayed: true };
  }
  const payload = {
    deal_id: input.dealId, provider: input.provider, country: input.countryCode.toUpperCase(), country_code: input.countryCode.toUpperCase(),
    currency: input.currency.toUpperCase(), amount: input.amount, provider_reference: input.reference,
    collection_reference: input.operation === "collection" ? input.reference : null,
    payout_reference: input.operation === "payout" ? input.reference : null,
    provider_status: "pending", settlement_status: input.operation === "collection" ? "collecting" : input.operation === "payout" ? "paying_out" : "reconciliation_required",
    payment_method: input.paymentMethod, operation: input.operation, idempotency_key: input.idempotencyKey,
    metadata: { orchestration: "jasnyx_provider_neutral" },
  };
  const { data, error } = await (admin as any).from("fiat_settlement_attempts").insert(payload).select("*").single();
  if (error?.code === "23505") {
    const { data: raced } = await (admin as any).from("fiat_settlement_attempts").select("*").eq("provider", input.provider).eq("idempotency_key", input.idempotencyKey).maybeSingle();
    if (raced && raced.deal_id === input.dealId && raced.operation === input.operation && raced.payment_method === input.paymentMethod && raced.country_code === input.countryCode.toUpperCase() && raced.provider_reference === input.reference && normalizeAmount(raced.amount) === normalizeAmount(input.amount) && raced.currency === input.currency.toUpperCase()) return { attempt: raced, replayed: true };
  }
  if (error || !data) throw new Error(`Fiat settlement attempt could not be created: ${error?.message || "unknown error"}`);
  await recordFinancialEvent({ eventType: "payment.requested", rail: "fiat", dealId: input.dealId, provider: input.provider, providerEventId: `attempt:${data.id}`, payload: { attemptId: data.id, operation: input.operation, paymentMethod: input.paymentMethod, countryCode: input.countryCode, currency: input.currency, amount: input.amount } });
  return { attempt: data, replayed: false };
}

export async function persistFiatProviderResult(input: {
  attemptId: string; result: FiatSettlementResult; operation: FiatOperation; metadata?: Record<string, unknown>;
}) {
  const admin = createSupabaseAdminClient();
  const { data: current, error: readError } = await (admin as any).from("fiat_settlement_attempts").select("deal_id,metadata").eq("id", input.attemptId).maybeSingle();
  if (readError || !current) throw new Error("Fiat settlement attempt could not be reloaded.");
  const settlementStatus = input.result.status === "failed" || input.result.status === "cancelled"
    ? "failed" : input.result.status === "successful" || input.result.status === "unknown" || input.result.status === "refunded"
      ? "reconciliation_required" : input.operation === "collection" ? "collecting" : input.operation === "payout" ? "paying_out" : "reconciliation_required";
  const metadata = { ...(current.metadata || {}), ...(input.metadata || {}), ...(input.result.checkoutUrl ? { checkoutUrl: input.result.checkoutUrl } : {}), providerResult: { status: input.result.status, providerReference: input.result.providerReference } };
  const { error } = await (admin as any).from("fiat_settlement_attempts").update({
    provider_reference: input.result.providerReference,
    provider_transaction_id: input.result.providerTransactionId ?? null,
    provider_status: input.result.status,
    settlement_status: settlementStatus,
    metadata,
  }).eq("id", input.attemptId);
  if (error) throw new Error(`Fiat provider result could not be persisted: ${error.message}`);
  await recordFinancialEvent({ eventType: input.result.status === "failed" || input.result.status === "cancelled" ? "payment.failed" : "payment.prepared", rail: "fiat", dealId: current.deal_id, provider: input.result.provider, providerEventId: `attempt:${input.attemptId}`, payload: { attemptId: input.attemptId, operation: input.operation, providerReference: input.result.providerReference, providerTransactionId: input.result.providerTransactionId ?? null, providerStatus: input.result.status } });
}

/** A timeout is ambiguous: never convert an unknown provider outcome into a failed payment. */
export async function markFiatAttemptUncertain(input: { attemptId: string; reason: string }) {
  const admin = createSupabaseAdminClient();
  const { data: current } = await (admin as any).from("fiat_settlement_attempts").select("deal_id,provider,metadata").eq("id", input.attemptId).maybeSingle();
  await (admin as any).from("fiat_settlement_attempts").update({
    provider_status: "unknown", settlement_status: "reconciliation_required",
    metadata: { ...(current?.metadata || {}), orchestrationUncertainty: input.reason.slice(0, 500), reconciliation_required_at: new Date().toISOString() },
  }).eq("id", input.attemptId);
  if (current?.deal_id) await recordFinancialEvent({ eventType: "provider.event_received", rail: "fiat", dealId: current.deal_id, provider: current.provider, providerEventId: `attempt:${input.attemptId}:uncertain`, payload: { attemptId: input.attemptId, status: "reconciliation_required", reason: input.reason.slice(0, 500) } });
}
