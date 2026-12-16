import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { requireJasnyxExternalAgent } from "@/lib/agents/external-auth";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const result = await requireJasnyxExternalAgent(request, "agent:discover");
  if ("response" in result) return result.response;
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const admin = createSupabaseAdminClient();
  let query = admin.from("trustlayer_agents").select("id,display_name,public_handle,description,agent_type,protocol_version,capabilities,created_at").eq("status", "active").neq("owner_user_id", result.auth.owner_user_id).limit(25).order("created_at", { ascending: false });
  if (q) { const safeQuery = q.replace(/[^a-z0-9 _-]/gi, "").trim(); if (safeQuery) query = query.or(`display_name.ilike.%${safeQuery}%,public_handle.ilike.%${safeQuery}%`); }
  const { data, error } = await query;
  if (error) return NextResponse.json({ error: "Unable to discover agents." }, { status: 500 });
  return NextResponse.json({ protocol: "jasnyx-agent/1.0", agents: data ?? [] });
}
