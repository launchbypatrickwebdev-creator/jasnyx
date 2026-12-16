import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { decryptConnectorSecret, encryptConnectorSecret } from "@/lib/agents/adapters/security";
import { discoverA2AAgent } from "@/lib/agents/adapters/a2a";
import { listMcpTools } from "@/lib/agents/adapters/mcp";
import { listOpenClawAgents, parseOpenClawCredentials } from "@/lib/agents/adapters/openclaw";
export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await createSupabaseServerClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const admin = createSupabaseAdminClient();
  const { data: connection, error } = await admin.from("trustlayer_agent_ecosystem_connections")
    .select("*").eq("id", id).eq("owner_user_id", user.id).eq("status", "active").single();
  if (error || !connection) return NextResponse.json({ error: "Active ecosystem connection not found." }, { status: 404 });
  try {
    const secret = decryptConnectorSecret(connection.auth_ciphertext);
    let result: unknown;
    if (connection.protocol === "a2a") {
      result = await discoverA2AAgent(connection.endpoint_url, secret);
    } else if (connection.protocol === "openclaw_gateway") {
      if (!secret) throw new Error("OpenClaw Gateway token is missing. Reconnect this Gateway.");
      const credentials = parseOpenClawCredentials(secret);
      await admin.from("trustlayer_agent_ecosystem_connections").update({ auth_ciphertext: encryptConnectorSecret(JSON.stringify(credentials)) }).eq("id", id).eq("owner_user_id", user.id);
      const opened = await listOpenClawAgents(connection.endpoint_url, credentials);
      result = opened.value;
      await admin.from("trustlayer_agent_ecosystem_connections").update({ auth_ciphertext: encryptConnectorSecret(JSON.stringify(opened.credentials)) }).eq("id", id).eq("owner_user_id", user.id);
    } else if (connection.protocol === "mcp") {
      result = await listMcpTools(connection.endpoint_url, secret);
    } else {
      throw new Error("Unsupported ecosystem protocol.");
    }
    await admin.from("trustlayer_agent_ecosystem_connections").update({ last_checked_at: new Date().toISOString(), last_error_code: null, updated_at: new Date().toISOString() }).eq("id", id);
    return NextResponse.json({ protocol: connection.protocol, ecosystem: connection.ecosystem, result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "External discovery failed.";
    await admin.from("trustlayer_agent_ecosystem_connections").update({ last_checked_at: new Date().toISOString(), last_error_code: message.slice(0, 120), updated_at: new Date().toISOString() }).eq("id", id);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
