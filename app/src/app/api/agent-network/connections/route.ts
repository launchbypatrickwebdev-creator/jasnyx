import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";

export const dynamic = "force-dynamic";
const ALLOWED_SCOPES = ["identity:read", "agent:discover", "negotiation:read", "negotiation:create", "negotiation:respond", "transaction:read", "security:inspect"];

export async function GET() {
  const session = await createSupabaseServerClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from("trustlayer_agent_connections")
    .select("id,agent_id,connector,external_agent_id,display_name,endpoint_url,scopes,status,expires_at,revoked_at,last_used_at,created_at,agent:trustlayer_agents(display_name,public_handle,agent_type)")
    .eq("owner_user_id", user.id).order("created_at", { ascending: false }).limit(100);
  if (error) {
    const missingMigration = /does not exist|schema cache|could not find the table/i.test(error.message);
    return NextResponse.json({ error: missingMigration ? "Agent connector migration is not applied. Apply 202611170001_jasnyx_agent_connectors.sql, then reload this page." : "Unable to load agent connections." }, { status: missingMigration ? 503 : 500 });
  }
  return NextResponse.json({ connections: data ?? [] });
}

export async function POST(request: Request) {
  const session = await createSupabaseServerClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const agentId = String(body.agentId ?? "");
    const connector = String(body.connector ?? "");
    const displayName = String(body.displayName ?? "").trim();
    const externalAgentId = String(body.externalAgentId ?? "").trim();
    const endpointUrl = String(body.endpointUrl ?? "").trim();
    const scopes = Array.isArray(body.scopes) ? [...new Set(body.scopes.map(String))] : [];
    if (!agentId || !["openclaw", "near", "custom"].includes(connector)) return NextResponse.json({ error: "Choose an agent and a supported connector." }, { status: 400 });
    if (displayName.length < 2 || displayName.length > 120) return NextResponse.json({ error: "Connection name must be 2–120 characters." }, { status: 400 });
    if (!scopes.length || scopes.some((scope) => !ALLOWED_SCOPES.includes(scope))) return NextResponse.json({ error: "Choose at least one supported permission scope." }, { status: 400 });
    let normalizedEndpointUrl: string | null = null;
    if (endpointUrl) {
      let parsed: URL;
      try { parsed = new URL(endpointUrl); } catch { return NextResponse.json({ error: "Enter a valid HTTPS endpoint URL." }, { status: 400 }); }
      if (parsed.protocol !== "https:" || parsed.username || parsed.password) return NextResponse.json({ error: "Connector endpoints must use HTTPS and cannot contain embedded credentials." }, { status: 400 });
      normalizedEndpointUrl = parsed.toString();
    }
    const admin = createSupabaseAdminClient();
    const { data: agent, error: agentError } = await admin.from("trustlayer_agents")
      .select("id,owner_user_id,status").eq("id", agentId).eq("owner_user_id", user.id).single();
    if (agentError || !agent || agent.status !== "active") return NextResponse.json({ error: "Select an active agent that you own." }, { status: 404 });

    const token = `jxag_${randomBytes(32).toString("base64url")}`;
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
    const { data, error } = await admin.rpc("tl_agent_create_external_connection", {
      p_owner_user_id: user.id,
      p_agent_id: agentId,
      p_connector: connector,
      p_external_agent_id: externalAgentId || null,
      p_display_name: displayName,
      p_endpoint_url: normalizedEndpointUrl,
      p_scopes: scopes,
      p_credential_hash: tokenHash,
      p_expires_at: expiresAt,
    });
    if (error || !data) {
      const message = error?.message ?? "Unable to create the agent connection.";
      const missingMigration = /does not exist|schema cache|could not find the function/i.test(message);
      return NextResponse.json({ error: missingMigration ? "Agent connector migration is not applied. Apply 202611170001_jasnyx_agent_connectors.sql, then retry." : message }, { status: missingMigration ? 503 : 400 });
    }
    return NextResponse.json({ connection: data, token, tokenShownOnce: true, apiBaseUrl: new URL("/api/agent/v1", request.url).toString() }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Invalid connection request." }, { status: 400 });
  }
}
