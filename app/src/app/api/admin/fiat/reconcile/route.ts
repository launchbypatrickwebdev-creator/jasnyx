import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { isFlutterwaveCustomerLaunchEnabled } from "@/lib/settlement/flutterwave";
import { markProviderEventProcessed } from "@/lib/settlement/provider-events";
import { reconcileFiatProviderEvent } from "@/lib/settlement/fiat-reconciliation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Replays persisted provider events after the provider/customer launch gate is explicitly opened. */
export async function GET(request: Request) {
  const secret = process.env.JASNYX_FIAT_RECONCILE_CRON_SECRET || process.env.CRON_SECRET;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!secret || !supplied || supplied !== secret) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (!isFlutterwaveCustomerLaunchEnabled()) return NextResponse.json({ launchLocked: true, processed: 0, message: "Fiat reconciliation remains locked until provider finalization and explicit launch approval." }, { status: 423 });
  const admin = createSupabaseAdminClient();
  const { data: events, error } = await (admin as any).from("settlement_provider_events")
    .select("id,provider,provider_event_id,event_type,payload,status").eq("provider", "flutterwave")
    .in("status", ["received", "reconciliation_required"]).order("created_at", { ascending: true }).limit(100);
  if (error) return NextResponse.json({ error: "Unable to load pending provider events." }, { status: 500 });
  const results = [];
  for (const event of events ?? []) {
    const data = event.payload?.data ?? {};
    const transactionId = String(data.id ?? data.transfer_id ?? "").trim();
    const reference = String(data.tx_ref ?? data.reference ?? data.flw_ref ?? "").trim();
    if (!transactionId) {
      await markProviderEventProcessed({ provider: event.provider, providerEventId: event.provider_event_id, status: "reconciliation_required" });
      results.push({ eventId: event.id, status: "reconciliation_required", reason: "Provider transaction ID missing." });
      continue;
    }
    try {
      const outcome = await reconcileFiatProviderEvent({ provider: event.provider, providerEventId: event.provider_event_id, transactionId, reference: reference || null });
      const status = outcome.status === "verified" ? "processed" : outcome.status === "unmatched" ? "unmatched" : outcome.status === "failed" ? "failed" : "reconciliation_required";
      await markProviderEventProcessed({ provider: event.provider, providerEventId: event.provider_event_id, status });
      results.push({ eventId: event.id, ...outcome });
    } catch (error) {
      await markProviderEventProcessed({ provider: event.provider, providerEventId: event.provider_event_id, status: "reconciliation_required" });
      results.push({ eventId: event.id, status: "reconciliation_required", reason: error instanceof Error ? error.message : "Reconciliation failed." });
    }
  }
  return NextResponse.json({ launchLocked: false, processed: results.length, results });
}
