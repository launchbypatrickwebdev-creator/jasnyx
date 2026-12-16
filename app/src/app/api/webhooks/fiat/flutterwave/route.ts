import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { flutterwaveProvider, isFlutterwaveCustomerLaunchEnabled } from "@/lib/settlement/flutterwave";
import { recordProviderEvent, markProviderEventProcessed } from "@/lib/settlement/provider-events";
import { reconcileFiatProviderEvent } from "@/lib/settlement/fiat-reconciliation";
import { recordFinancialEvent } from "@/lib/network/financial-events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Signature-verified, idempotent intake. Payload receipt alone never changes a deal's settlement state. */
export async function POST(request: Request) {
  const rawBody = await request.text();
  if (rawBody.length > 1_000_000) return NextResponse.json({ error: "Webhook payload too large." }, { status: 413 });
  if (!(await flutterwaveProvider.verifyWebhook(request.headers, rawBody))) return NextResponse.json({ error: "Invalid Flutterwave webhook signature." }, { status: 401 });
  let body: Record<string, any>;
  try {
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid");
    body = parsed as Record<string, any>;
  } catch { return NextResponse.json({ error: "Invalid webhook JSON." }, { status: 400 }); }

  const data = body.data && typeof body.data === "object" ? body.data : {};
  const eventType = String(body.event ?? body.type ?? "unknown").slice(0, 120);
  const transactionId = String(data.id ?? data.transfer_id ?? "").trim();
  const stableId = String(body.id ?? data.id ?? data.transfer_id ?? data.reference ?? "").trim();
  if (!stableId) return NextResponse.json({ error: "Webhook is missing a stable provider event identifier." }, { status: 400 });
  const providerEventId = createHash("sha256").update(`${eventType}|${stableId}`).digest("hex");
  const safePayload = {
    event: eventType,
    data: {
      id: data.id ?? null, tx_ref: data.tx_ref ?? null, reference: data.reference ?? null,
      status: data.status ?? null, amount: data.amount ?? null, currency: data.currency ?? null,
      payment_type: data.payment_type ?? null, flw_ref: data.flw_ref ?? null, created_at: data.created_at ?? null,
    },
  };
  try {
    const result = await recordProviderEvent({ provider: "flutterwave", providerEventId, eventType, payload: safePayload });
    await recordFinancialEvent({ eventType: "provider.event_received", rail: "fiat", provider: "flutterwave", providerEventId, payload: { eventType, transactionId: transactionId || null, duplicate: result.duplicate } });
    let reconciliation: Record<string, unknown> = { status: "deferred_provider_launch_locked" };
    if (!result.duplicate && isFlutterwaveCustomerLaunchEnabled() && transactionId) {
      try {
        const reference = String(data.tx_ref ?? data.reference ?? data.flw_ref ?? "").trim();
        const outcome = await reconcileFiatProviderEvent({ provider: "flutterwave", providerEventId, transactionId, reference: reference || null });
        reconciliation = outcome;
        await markProviderEventProcessed({ provider: "flutterwave", providerEventId, status: outcome.status === "verified" ? "processed" : outcome.status === "unmatched" ? "unmatched" : outcome.status === "failed" ? "failed" : "reconciliation_required" });
      } catch {
        await markProviderEventProcessed({ provider: "flutterwave", providerEventId, status: "reconciliation_required" });
        reconciliation = { status: "reconciliation_required" };
      }
    }
    return NextResponse.json({ received: true, duplicate: result.duplicate, reconciliation }, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Unable to persist provider event." }, { status: 500 });
  }
}
