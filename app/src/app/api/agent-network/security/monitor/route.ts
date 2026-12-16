import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { scanSecurityWallet } from "@/lib/agents/security-monitor";
import { getSolanaNetwork } from "@/lib/network/rpc-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const admin = createSupabaseAdminClient();
  const [monitors, incidents] = await Promise.all([
    (admin as any).from("trustlayer_security_wallet_monitors").select("*").eq("owner_user_id", user.id).order("created_at", { ascending: false }),
    (admin as any).from("trustlayer_security_incidents").select("*").eq("owner_user_id", user.id).order("opened_at", { ascending: false }).limit(50),
  ]);
  if (monitors.error || incidents.error) return NextResponse.json({ error: "Unable to load security monitoring state." }, { status: 500 });
  return NextResponse.json({ monitors: monitors.data ?? [], incidents: incidents.data ?? [] }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const body = await request.json();
    const action = String(body.action || "add");
    const admin = createSupabaseAdminClient();
    if (action === "add") {
      const walletAddress = new PublicKey(String(body.walletAddress || "")).toBase58();
      const { data, error } = await (admin as any).from("trustlayer_security_wallet_monitors").insert({
        owner_user_id: user.id, network: `solana-${getSolanaNetwork()}`, wallet_address: walletAddress,
        label: body.label ? String(body.label).slice(0, 80) : null, source: "owner_added", status: "active",
      }).select("*").single();
      if (error || !data) return NextResponse.json({ error: "Unable to create wallet monitor." }, { status: 500 });
      return NextResponse.json({ monitor: data }, { status: 201 });
    }
    if (action === "scan") {
      const monitorId = String(body.monitorId || "");
      if (!monitorId) return NextResponse.json({ error: "monitorId is required." }, { status: 400 });
      const result = await scanSecurityWallet({ ownerUserId: user.id, monitorId });
      return NextResponse.json({ result });
    }
    if (action === "pause" || action === "resume" || action === "revoke") {
      const monitorId = String(body.monitorId || "");
      if (!monitorId) return NextResponse.json({ error: "monitorId is required." }, { status: 400 });
      const { data, error } = await (admin as any).from("trustlayer_security_wallet_monitors")
        .update({ status: action === "pause" ? "paused" : action === "resume" ? "active" : "revoked", updated_at: new Date().toISOString() })
        .eq("id", monitorId).eq("owner_user_id", user.id).select("id,status").maybeSingle();
      if (error || !data) return NextResponse.json({ error: "Wallet monitor not found or could not be updated." }, { status: 404 });
      return NextResponse.json({ monitor: data });
    }
    return NextResponse.json({ error: "Unsupported monitoring action." }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Security monitor request failed." }, { status: 400 });
  }
}
