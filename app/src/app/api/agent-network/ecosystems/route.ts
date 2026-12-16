import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { assertSafeRemoteUrl, encryptConnectorSecret } from "@/lib/agents/adapters/security";
import { createOpenClawCredentials } from "@/lib/agents/adapters/openclaw";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await createSupabaseServerClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from("trustlayer_agent_ecosystem_connections")
    .select("id,ecosystem,protocol,display_name,endpoint_url,status,last_checked_at,last_error_code,metadata,created_at,updated_at")
    .eq("owner_user_id", user.id).order("created_at", { ascending: false }).limit(100);
  if (error) return NextResponse.json({ error: "Ecosystem connections are unavailable. Apply the Agent Goals and Federation migration first." }, { status: 503 });
  return NextResponse.json({ connections: data ?? [] });
}

export async function POST(request: Request) {
  const session = await createSupabaseServerClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const ecosystem = String(body.ecosystem ?? "");
    const protocol = String(body.protocol ?? "");
    const displayName = String(body.displayName ?? "").trim();
    const endpointUrl = String(body.endpointUrl ?? "").trim();
    const secret = String(body.secret ?? "");
    const allowTaskDispatch = body.allowTaskDispatch === true;
    if (!["openclaw", "near", "custom"].includes(ecosystem)) return NextResponse.json({ error: "Choose a supported ecosystem." }, { status: 400 });
    if (!["a2a", "mcp", "openclaw_gateway"].includes(protocol)) return NextResponse.json({ error: "Choose a supported protocol." }, { status: 400 });
    if (ecosystem === "openclaw" && protocol === "openclaw_gateway" && !secret) return NextResponse.json({ error: "An OpenClaw Gateway token is required." }, { status: 400 });
    if (ecosystem !== "openclaw" && protocol === "openclaw_gateway") return NextResponse.json({ error: "OpenClaw Gateway protocol is only available for OpenClaw ecosystem connections." }, { status: 400 });
    if (ecosystem !== "custom" && protocol === "mcp") return NextResponse.json({ error: "MCP tool-server connections must use the Custom ecosystem option." }, { status: 400 });
    if (displayName.length < 2 || displayName.length > 120) return NextResponse.json({ error: "Connection name must be 2–120 characters." }, { status: 400 });
    const parsed = await assertSafeRemoteUrl(endpointUrl, protocol === "openclaw_gateway" ? ["wss:"] : ["https:"]);
    const secretPayload = secret ? (protocol === "openclaw_gateway" ? JSON.stringify(createOpenClawCredentials(secret, allowTaskDispatch)) : secret) : null;
    const encrypted = secretPayload ? encryptConnectorSecret(secretPayload) : null;
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.from("trustlayer_agent_ecosystem_connections").insert({
      id: randomUUID(), owner_user_id: user.id, ecosystem, protocol, display_name: displayName,
      endpoint_url: parsed.toString(), auth_ciphertext: encrypted, status: "active", metadata: { allowTaskDispatch: protocol === "openclaw_gateway" && allowTaskDispatch },
    }).select("id,ecosystem,protocol,display_name,endpoint_url,status,created_at").single();
    if (error || !data) return NextResponse.json({ error: "Unable to save ecosystem connection. Check that the federation migration has been applied." }, { status: 503 });
    return NextResponse.json({ connection: data }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Invalid ecosystem connection." }, { status: 400 });
  }
}
