import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { scanSecurityWallet } from "@/lib/agents/security-monitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const secret = process.env.JASNYX_SECURITY_MONITOR_CRON_SECRET || process.env.CRON_SECRET;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!secret || !supplied || supplied !== secret) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const admin = createSupabaseAdminClient();
  const { data: monitors, error } = await (admin as any).from("trustlayer_security_wallet_monitors").select("id,owner_user_id").eq("status", "active").limit(250);
  if (error) return NextResponse.json({ error: "Unable to load active wallet monitors." }, { status: 500 });
  const results = [];
  for (const monitor of monitors ?? []) {
    try { results.push(await scanSecurityWallet({ ownerUserId: monitor.owner_user_id, monitorId: monitor.id })); }
    catch (error) { results.push({ monitorId: monitor.id, error: error instanceof Error ? error.message : "scan failed" }); }
  }
  return NextResponse.json({ scannedMonitors: results.length, results });
}
