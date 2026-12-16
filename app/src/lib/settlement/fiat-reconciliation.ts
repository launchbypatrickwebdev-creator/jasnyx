import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { getFiatProvider } from "@/lib/settlement/providers";
import { recordFinancialEvent } from "@/lib/network/financial-events";
import { assertFiatSettlementTransition, deriveFiatSettlementOutcome, type FiatSettlementStatus } from "@/lib/settlement/fiat";

/** Reconcile a provider event against the provider's authenticated status API; webhook payload alone never changes settlement state. */
export async function reconcileFiatProviderEvent(input: { provider: string; providerEventId: string; transactionId: string; reference?: string | null }) {
  const admin = createSupabaseAdminClient();
  const provider = getFiatProvider(input.provider);
  if (!provider) return { status: "unsupported_provider" as const };
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(input.transactionId)) throw new Error("Invalid provider transaction identifier.");
  let lookup = (admin as any).from("fiat_settlement_attempts")
    .select("id,deal_id,provider,operation,payment_method,country_code,currency,amount,provider_reference,collection_reference,payout_reference,provider_transaction_id,metadata,settlement_status")
    .eq("provider", input.provider);
  if (input.reference && /^[a-zA-Z0-9_-]{1,128}$/.test(input.reference)) lookup = lookup.or(`provider_transaction_id.eq.${input.transactionId},provider_reference.eq.${input.reference},collection_reference.eq.${input.reference},payout_reference.eq.${input.reference}`);
  else lookup = lookup.eq("provider_transaction_id", input.transactionId);
  const { data: attempt, error } = await lookup.maybeSingle();
  if (error) throw new Error(`Fiat attempt lookup failed: ${error.message}`);
  if (!attempt) return { status: "unmatched" as const };
  const operation = String(attempt.operation);
  if (operation !== "collection" && operation !== "payout") return { status: "manual_review" as const };
  const expectedReference = String(operation === "payout" ? attempt.payout_reference || attempt.provider_reference : attempt.collection_reference || attempt.provider_reference || "");
  if (!expectedReference) return { status: "reconciliation_required" as const };
  const verification = operation === "collection"
    ? await provider.verifyCollection({ providerTransactionId: input.transactionId, expectedReference, expectedCurrency: String(attempt.currency), expectedAmount: String(attempt.amount) })
    : await provider.verifyPayout({ providerTransactionId: input.transactionId, expectedReference, expectedCurrency: String(attempt.currency), expectedAmount: String(attempt.amount) });
  const settlementStatus = deriveFiatSettlementOutcome({ operation: operation as "collection" | "payout", verified: verification.verified, providerStatus: verification.status });
  assertFiatSettlementTransition(String(attempt.settlement_status) as FiatSettlementStatus, settlementStatus);
  const { error: updateError } = await (admin as any).from("fiat_settlement_attempts").update({
    provider_status: verification.status, provider_transaction_id: input.transactionId, settlement_status: settlementStatus,
    metadata: { ...(attempt.metadata || {}), reconciliation: { verified: verification.verified, reason: verification.reason, provider_event_id: input.providerEventId, checked_at: new Date().toISOString() } },
  }).eq("id", attempt.id);
  if (updateError) throw new Error(`Fiat attempt reconciliation update failed: ${updateError.message}`);
  if (verification.verified && operation === "collection") {
    const { data: priorSummary } = await (admin as any).from("fiat_settlements").select("paid_at,payment_url").eq("deal_id", attempt.deal_id).maybeSingle();
    const summaryUpdate: Record<string, unknown> = {
      deal_id: attempt.deal_id, provider: input.provider, currency: String(attempt.currency).toUpperCase(),
      amount: attempt.amount, provider_reference: attempt.provider_reference, provider_status: verification.status, verified_at: new Date().toISOString(),
      paid_at: verification.status === "successful" ? new Date().toISOString() : priorSummary?.paid_at ?? null,
      payment_url: priorSummary?.payment_url ?? attempt.metadata?.checkoutUrl ?? null,
    };
    const { error: summaryError } = await (admin as any).from("fiat_settlements").upsert(summaryUpdate, { onConflict: "deal_id" });
    if (summaryError) throw new Error(`Fiat settlement summary reconciliation failed: ${summaryError.message}`);
  }
  await recordFinancialEvent({ eventType: verification.verified ? "provider.event_verified" : "provider.event_received", rail: "fiat", dealId: attempt.deal_id, provider: input.provider, providerEventId: input.providerEventId, payload: { attemptId: attempt.id, operation, settlementStatus, verified: verification.verified, reason: verification.reason } });
  const outcomeStatus = verification.verified ? "verified" as const
    : verification.status === "failed" || verification.status === "cancelled" ? "failed" as const
      : "reconciliation_required" as const;
  return { status: outcomeStatus, attemptId: attempt.id, settlementStatus, reason: verification.reason };
}
