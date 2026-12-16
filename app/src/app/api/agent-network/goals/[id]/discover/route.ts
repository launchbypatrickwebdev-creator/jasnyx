import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { decryptConnectorSecret, encryptConnectorSecret } from "@/lib/agents/adapters/security";
import { discoverA2AAgent } from "@/lib/agents/adapters/a2a";
import { listOpenClawAgents, parseOpenClawCredentials } from "@/lib/agents/adapters/openclaw";
export const dynamic = "force-dynamic";

function scoreMatch(capabilities: string[], query: string) {
  const terms = query.toLowerCase().split(/[^a-z0-9]+/).filter((x) => x.length > 2);
  if (!terms.length) return 0;
  const haystack = capabilities.join(" ").toLowerCase();
  const matches = terms.filter((term) => haystack.includes(term)).length;
  return Math.min(100, Math.round((matches / terms.length) * 100));
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await createSupabaseServerClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const admin = createSupabaseAdminClient();
  const { data: goal, error: goalError } = await admin.from("trustlayer_agent_goals").select("*").eq("id", id).eq("owner_user_id", user.id).maybeSingle();
  if (goalError || !goal) return NextResponse.json({ error: "Goal not found." }, { status: 404 });
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const connectionIds = Array.isArray(body.connectionIds) ? body.connectionIds.map(String).slice(0, 20) : [];
  const queryText = `${goal.title} ${goal.objective} ${goal.requirements} ${goal.category}`;
  if (!goal.linked_negotiation_id && !goal.linked_transaction_id && !["completed", "cancelled", "paused"].includes(goal.status)) {
    await admin.from("trustlayer_agent_goals").update({ status: "discovering", updated_at: new Date().toISOString() }).eq("id", id);
  }

  const { data: internalAgents, error: internalError } = await admin.from("trustlayer_agents")
    .select("id,owner_user_id,display_name,public_handle,description,agent_type,protocol_version,capabilities,status")
    .eq("status", "active").neq("owner_user_id", user.id).neq("agent_type", "buyer").limit(100);
  if (internalError) return NextResponse.json({ error: "Jasnyx agent directory is unavailable." }, { status: 500 });
  const internalMatches = (internalAgents ?? []).map((agent) => {
    const caps = Array.isArray(agent.capabilities) ? agent.capabilities.map(String) : [];
    const score = scoreMatch([agent.display_name, agent.description ?? "", ...caps], queryText);
    return { goal_id: id, source: "jasnyx", protocol: "jasnyx-agent", external_agent_id: agent.id, display_name: agent.display_name, description: agent.description, endpoint_url: null, capabilities: caps, agent_card: { jasnyxAgentId: agent.id, publicHandle: agent.public_handle, agentType: agent.agent_type, ownerUserId: agent.owner_user_id, protocolVersion: agent.protocol_version }, match_score: score, status: "discovered" };
  }).filter((item) => item.match_score > 0);
  if (internalMatches.length) await admin.from("trustlayer_agent_goal_matches").upsert(internalMatches, { onConflict: "goal_id,source,external_agent_id" });

  const externalResults: Array<{ ecosystem: string; discovered: number; error?: string }> = [];
  if (connectionIds.length) {
    const { data: connections } = await admin.from("trustlayer_agent_ecosystem_connections").select("*")
      .in("id", connectionIds).eq("owner_user_id", user.id).eq("status", "active");
    for (const connection of connections ?? []) {
      try {
        const secret = decryptConnectorSecret(connection.auth_ciphertext);
        let agents: Array<{ externalAgentId: string; displayName: string; description: string | null; endpointUrl: string | null; capabilities: string[]; protocol: "a2a" | "openclaw-gateway"; card: Record<string, unknown> }> = [];
        if (connection.protocol === "a2a") agents = [await discoverA2AAgent(connection.endpoint_url, secret)];
        else if (connection.protocol === "openclaw_gateway" && secret) {
          const credentials = parseOpenClawCredentials(secret);
          await admin.from("trustlayer_agent_ecosystem_connections").update({ auth_ciphertext: encryptConnectorSecret(JSON.stringify(credentials)) }).eq("id", connection.id).eq("owner_user_id", user.id);
          const opened = await listOpenClawAgents(connection.endpoint_url, credentials);
          agents = opened.value;
          await admin.from("trustlayer_agent_ecosystem_connections").update({ auth_ciphertext: encryptConnectorSecret(JSON.stringify(opened.credentials)), last_checked_at: new Date().toISOString(), last_error_code: null, updated_at: new Date().toISOString() }).eq("id", connection.id).eq("owner_user_id", user.id);
        }
        else if (connection.protocol === "mcp") {
          externalResults.push({ ecosystem: connection.ecosystem, discovered: 0, error: "MCP exposes tools and data, not agent marketplace entries. View its tool catalog from Connections." });
          continue;
        }
        const rows = agents.map((agent) => ({
          goal_id: id, ecosystem_connection_id: connection.id, source: connection.ecosystem,
          protocol: agent.protocol === "a2a" ? "a2a" : "openclaw-gateway",
          external_agent_id: `${connection.id}:${agent.externalAgentId}`, display_name: agent.displayName,
          description: agent.description, endpoint_url: agent.endpointUrl,
          capabilities: agent.capabilities, agent_card: { ...agent.card, jasnyxExternalAgentId: agent.externalAgentId },
          match_score: scoreMatch([agent.displayName, agent.description ?? "", ...agent.capabilities], queryText), status: "discovered",
        }));
        if (rows.length) {
          const { error } = await admin.from("trustlayer_agent_goal_matches").upsert(rows, { onConflict: "goal_id,source,external_agent_id" });
          if (error) throw new Error("Unable to store external agent results.");
        }
        externalResults.push({ ecosystem: connection.ecosystem, discovered: rows.length });
      } catch (error) {
        externalResults.push({ ecosystem: connection.ecosystem, discovered: 0, error: error instanceof Error ? error.message : "Discovery failed." });
      }
    }
  }
  const { data: matches } = await admin.from("trustlayer_agent_goal_matches").select("*").eq("goal_id", id).order("match_score", { ascending: false }).limit(100);
  if (goal.selected_match_id) {
    await admin.from("trustlayer_agent_goal_matches").update({ status: "selected", updated_at: new Date().toISOString() }).eq("id", goal.selected_match_id).eq("goal_id", id);
  }
  if (!goal.linked_negotiation_id && !goal.linked_transaction_id && !["completed", "cancelled", "paused"].includes(goal.status)) {
    await admin.from("trustlayer_agent_goals").update({ status: goal.selected_match_id ? "agent_selected" : matches?.length ? "discovering" : "draft", updated_at: new Date().toISOString() }).eq("id", id);
  }
  return NextResponse.json({ matches: matches ?? [], internalDiscovered: internalMatches.length, externalResults });
}
