import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { decryptConnectorSecret, encryptConnectorSecret } from "@/lib/agents/adapters/security";
import { getA2ATask } from "@/lib/agents/adapters/a2a";
import { getOpenClawRun, parseOpenClawCredentials } from "@/lib/agents/adapters/openclaw";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; runId: string }> }) {
  const { id, runId } = await params;
  const session = await createSupabaseServerClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const admin = createSupabaseAdminClient();
  const { data: run } = await admin.from("trustlayer_agent_goal_runs").select("*").eq("id", runId).eq("goal_id", id).eq("owner_user_id", user.id).maybeSingle();
  if (!run) return NextResponse.json({ error: "Execution record not found." }, { status: 404 });
  if (!run.remote_task_id) return NextResponse.json({ run, refreshed: false, note: "This runtime did not return a remote task identifier." });
  const { data: match } = await admin.from("trustlayer_agent_goal_matches").select("*").eq("id", run.match_id).maybeSingle();
  const { data: connection } = match?.ecosystem_connection_id ? await admin.from("trustlayer_agent_ecosystem_connections").select("*").eq("id", match.ecosystem_connection_id).eq("owner_user_id", user.id).eq("status", "active").maybeSingle() : { data: null };
  if (!match?.endpoint_url || !connection) return NextResponse.json({ run, refreshed: false, note: "The original external connection is no longer active." });
  try {
    const secret = decryptConnectorSecret(connection.auth_ciphertext);
    if (run.protocol === "openclaw-gateway" && !secret) throw new Error("The OpenClaw Gateway credential is unavailable. Reconnect the Gateway before polling.");
    let task: Record<string, unknown>;
    if (run.protocol === "a2a") task = await getA2ATask({ endpointUrl: match.endpoint_url, token: secret, taskId: run.remote_task_id, protocolVersion: String((match.agent_card as Record<string, unknown>).jasnyxA2AProtocolVersion ?? "0.3") });
    else {
      const credentials = parseOpenClawCredentials(secret!);
      await admin.from("trustlayer_agent_ecosystem_connections").update({ auth_ciphertext: encryptConnectorSecret(JSON.stringify(credentials)) }).eq("id", connection.id).eq("owner_user_id", user.id);
      const opened = await getOpenClawRun(connection.endpoint_url, credentials, run.remote_task_id);
      task = opened.value as Record<string, unknown>;
      await admin.from("trustlayer_agent_ecosystem_connections").update({ auth_ciphertext: encryptConnectorSecret(JSON.stringify(opened.credentials)), updated_at: new Date().toISOString() }).eq("id", connection.id).eq("owner_user_id", user.id);
    }
    const state = String((task.status as Record<string, unknown> | undefined)?.state ?? task.status ?? "unknown").toLowerCase();
    const status = state.includes("completed") || state === "ok" ? "completed" : state.includes("failed") ? "failed" : state.includes("cancel") ? "cancelled" : state.includes("input") ? "input_required" : state.includes("work") || state.includes("running") ? "working" : "unknown";
    const { data: updated } = await admin.from("trustlayer_agent_goal_runs").update({ status, result: task, last_polled_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", runId).eq("owner_user_id", user.id).select("*").single();
    if (status === "completed") {
      const { data: goal } = await admin.from("trustlayer_agent_goals").select("linked_negotiation_id,linked_transaction_id").eq("id", id).eq("owner_user_id", user.id).maybeSingle();
      if (goal && !goal.linked_negotiation_id && !goal.linked_transaction_id) {
        await admin.from("trustlayer_agent_goals").update({ status: "completed", updated_at: new Date().toISOString() }).eq("id", id).eq("owner_user_id", user.id);
      }
    }
    return NextResponse.json({ run: updated ?? run, task, refreshed: true });
  } catch (error) { return NextResponse.json({ run, refreshed: false, error: error instanceof Error ? error.message : "Task status unavailable." }, { status: 502 }); }
}
