import { createHash } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";

export type FinancialEventType = "payment.requested" | "payment.prepared" | "payment.submitted" | "payment.confirmed" | "payment.finalized" | "payment.failed" | "settlement.reconciled" | "provider.event_received" | "provider.event_verified" | "security.firewall_allowed" | "security.firewall_blocked" | "liquidity.quote_created" | "liquidity.swap_prepared" | "liquidity.swap_failed" | "liquidity.swap_output_below_minimum" | "liquidity.swap_requires_reconciliation" | "liquidity.swap_verified" | "settlement.snapshot_read" | "network.adapter_probe";

export async function recordFinancialEvent(input: {
  eventType: FinancialEventType; rail: "crypto" | "fiat"; network?: string | null; dealId?: string | null;
  paymentRequestId?: string | null; signature?: string | null; provider?: string | null; providerEventId?: string | null;
  actorUserId?: string | null; payload?: Record<string, unknown>; eventIdempotencyKey?: string;
}) {
  const idempotencyKey = input.eventIdempotencyKey || createHash("sha256").update([
    input.eventType, input.rail, input.dealId ?? "", input.paymentRequestId ?? "", input.signature ?? "", input.provider ?? "", input.providerEventId ?? "",
  ].join("|")).digest("hex");
  const admin = createSupabaseAdminClient();
  const { data, error } = await (admin as any).from("trustlayer_financial_events").upsert({
    idempotency_key: idempotencyKey, event_type: input.eventType, rail: input.rail,
    network: input.network ?? null, deal_id: input.dealId ?? null, payment_request_id: input.paymentRequestId ?? null,
    transaction_signature: input.signature ?? null, provider: input.provider ?? null, provider_event_id: input.providerEventId ?? null,
    actor_user_id: input.actorUserId ?? null, payload: input.payload ?? {},
  }, { onConflict: "idempotency_key", ignoreDuplicates: true }).select("id,idempotency_key").maybeSingle();
  if (error) throw new Error(`Financial event could not be recorded: ${error.message}`);
  return data;
}
