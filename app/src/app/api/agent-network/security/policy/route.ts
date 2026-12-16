import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function keys(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > 100) throw new Error("Program and destination allowlists must be arrays of at most 100 addresses.");
  return [...new Set(value.map((entry) => new PublicKey(String(entry)).toBase58()))];
}

export async function GET(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const agentId = new URL(request.url).searchParams.get("agentId");
  if (!agentId) return NextResponse.json({ error: "agentId is required." }, { status: 400 });
  const admin = createSupabaseAdminClient();
  const { data, error } = await (admin as any).from("trustlayer_agent_security_policies").select("*").eq("owner_user_id", user.id).eq("agent_id", agentId).maybeSingle();
  if (error) return NextResponse.json({ error: "Unable to load security policy." }, { status: 500 });
  return NextResponse.json({ policy: data });
}

export async function PUT(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const body = await request.json();
    const agentId = String(body.agentId || "");
    if (!agentId) return NextResponse.json({ error: "agentId is required." }, { status: 400 });
    const allowedProgramIds = keys(body.allowedProgramIds ?? []);
    const deniedProgramIds = keys(body.deniedProgramIds ?? []);
    const allowedDestinationWallets = keys(body.allowedDestinationWallets ?? []);
    const admin = createSupabaseAdminClient();
    const { data: agent, error: agentError } = await (admin as any).from("trustlayer_agents").select("id").eq("id", agentId).eq("owner_user_id", user.id).maybeSingle();
    if (agentError || !agent) return NextResponse.json({ error: "Agent not found for this owner." }, { status: 404 });
    const payload = { owner_user_id: user.id, agent_id: agentId, allowed_program_ids: allowedProgramIds, denied_program_ids: deniedProgramIds, allowed_destination_wallets: allowedDestinationWallets, require_owner_approval: body.requireOwnerApproval !== false, monitor_wallets: body.monitorWallets !== false, updated_at: new Date().toISOString() };
    const { data: existing } = await (admin as any).from("trustlayer_agent_security_policies").select("id").eq("owner_user_id", user.id).eq("agent_id", agentId).maybeSingle();
    const query = existing?.id
      ? (admin as any).from("trustlayer_agent_security_policies").update(payload).eq("id", existing.id)
      : (admin as any).from("trustlayer_agent_security_policies").insert(payload);
    const { data, error } = await query.select("*").single();
    if (error) return NextResponse.json({ error: `Security policy could not be saved: ${error.message}` }, { status: 500 });
    return NextResponse.json({ policy: data });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid security policy." }, { status: 400 });
  }
}
