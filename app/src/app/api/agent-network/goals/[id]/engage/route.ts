import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { decryptConnectorSecret, encryptConnectorSecret } from "@/lib/agents/adapters/security";
import { sendA2ATask } from "@/lib/agents/adapters/a2a";
import { sendOpenClawTask, parseOpenClawCredentials } from "@/lib/agents/adapters/openclaw";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await createSupabaseServerClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const matchId = String(body.matchId ?? "");
  if (!matchId) return NextResponse.json({ error: "Select an agent first." }, { status: 400 });
  const admin = createSupabaseAdminClient();
  const [{ data: goal }, { data: match }] = await Promise.all([
    admin.from("trustlayer_agent_goals").select("*").eq("id", id).eq("owner_user_id", user.id).maybeSingle(),
    admin.from("trustlayer_agent_goal_matches").select("*").eq("id", matchId).eq("goal_id", id).maybeSingle(),
  ]);
  if (!goal || !match) return NextResponse.json({ error: "Goal or selected agent not found." }, { status: 404 });
  if (goal.linked_negotiation_id || goal.linked_transaction_id) return NextResponse.json({ error: "This goal is already linked to a formal Jasnyx negotiation or transaction. Use that lifecycle instead of dispatching a new external task." }, { status: 409 });
  if (goal.selected_match_id !== match.id) return NextResponse.json({ error: "Select this agent for the goal before dispatching it." }, { status: 409 });
  if (["paused", "cancelled", "completed"].includes(goal.status)) return NextResponse.json({ error: "This goal is not currently accepting new task dispatches." }, { status: 409 });
  if (match.source === "jasnyx") return NextResponse.json({ error: "This is a Jasnyx-registered agent. Use Start negotiation to engage it through the existing Jasnyx negotiation engine." }, { status: 409 });
  if (!match.ecosystem_connection_id) return NextResponse.json({ error: "The selected external agent is not linked to an active ecosystem connection." }, { status: 409 });
  const { data: connection } = await admin.from("trustlayer_agent_ecosystem_connections").select("*")
    .eq("id", match.ecosystem_connection_id).eq("owner_user_id", user.id).eq("status", "active").maybeSingle();
  if (!connection) return NextResponse.json({ error: "The ecosystem connection is revoked or unavailable." }, { status: 409 });
  const token = decryptConnectorSecret(connection.auth_ciphertext);
  const message = [
    `JASNYX AGENT GOAL: ${goal.title}`,
    `Objective: ${goal.objective}`,
    `Requirements: ${goal.requirements || "Not separately specified."}`,
    `Desired outcome: ${goal.desired_outcome || "As described in the objective."}`,
    `Deliverable: ${goal.acceptance_criteria || "Propose a clear deliverable and acceptance criteria."}`,
    `Budget: ${goal.budget_amount ? `${goal.budget_amount} ${goal.budget_currency}` : "Not specified; propose terms before any commitment."}`,
    `Constraints: ${JSON.stringify(goal.constraints ?? {})}`,
    "Jasnyx note: this request authorizes task discussion only. It does not authorize payments, wallet signatures, financial commitments, or external tool actions beyond the receiving runtime's own permissions. Return a clear proposal and task identifier.",
  ].join("\n\n");
  const requestHash = createHash("sha256").update(`${id}:${match.id}:${message}`).digest("hex");
  const idempotencyKey = String(body.idempotencyKey ?? randomUUID()).slice(0, 128);
  if (idempotencyKey.length < 8) return NextResponse.json({ error: "A stable idempotency key is required." }, { status: 400 });
  const { data: priorRun } = await admin.from("trustlayer_agent_goal_runs").select("*").eq("goal_id", id).eq("idempotency_key", idempotencyKey).maybeSingle();
  if (priorRun) {
    if (priorRun.request_hash !== requestHash) return NextResponse.json({ error: "This idempotency key was already used for a different goal request." }, { status: 409 });
    return NextResponse.json({ run: priorRun, replayed: true, note: "Jasnyx did not submit the task again." });
  }
  const { data: activeRun } = await admin.from("trustlayer_agent_goal_runs").select("id,status")
    .eq("goal_id", id).eq("match_id", match.id).in("status", ["submitted", "working", "input_required", "unknown"]).order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (activeRun) return NextResponse.json({ error: `An existing task for this agent is ${activeRun.status}. Refresh or inspect that execution before submitting another task.`, runId: activeRun.id }, { status: 409 });
  const { data: reservedRun, error: reserveError } = await admin.from("trustlayer_agent_goal_runs").insert({
    goal_id: id, match_id: match.id, owner_user_id: user.id, protocol: match.protocol === "a2a" ? "a2a" : "openclaw-gateway",
    idempotency_key: idempotencyKey, request_hash: requestHash, status: "submitted", result: { dispatch_state: "pending" },
  }).select("*").single();
  if (reserveError || !reservedRun) {
    const { data: raced } = await admin.from("trustlayer_agent_goal_runs").select("*").eq("goal_id", id).eq("idempotency_key", idempotencyKey).maybeSingle();
    if (raced?.request_hash === requestHash) return NextResponse.json({ run: raced, replayed: true, note: "A task dispatch with this key is already reserved; it was not resubmitted." });
    return NextResponse.json({ error: "Unable to reserve this goal execution safely." }, { status: 409 });
  }
  try {
    let result: Record<string, unknown>;
    let protocol: "a2a" | "openclaw-gateway";
    if (match.protocol === "a2a") {
      result = await sendA2ATask({ endpointUrl: match.endpoint_url, token, message, contextId: id, idempotencyKey, protocolVersion: String((match.agent_card as Record<string, unknown>).jasnyxA2AProtocolVersion ?? "0.3") });
      protocol = "a2a";
    } else if (match.protocol === "openclaw-gateway" && token) {
      const openClawAgentId = String((match.agent_card as Record<string, unknown>).jasnyxExternalAgentId ?? match.external_agent_id);
      const credentials = parseOpenClawCredentials(token);
      await admin.from("trustlayer_agent_ecosystem_connections").update({ auth_ciphertext: encryptConnectorSecret(JSON.stringify(credentials)) }).eq("id", connection.id).eq("owner_user_id", user.id);
      const opened = await sendOpenClawTask({ url: connection.endpoint_url, credentials, agentId: openClawAgentId, message, idempotencyKey });
      result = opened.value as Record<string, unknown>;
      await admin.from("trustlayer_agent_ecosystem_connections").update({ auth_ciphertext: encryptConnectorSecret(JSON.stringify(opened.credentials)), updated_at: new Date().toISOString() }).eq("id", connection.id).eq("owner_user_id", user.id);
      protocol = "openclaw-gateway";
    } else return NextResponse.json({ error: "Selected agent protocol is not supported for task dispatch." }, { status: 400 });
    const remoteTaskId = String(result.id ?? result.runId ?? (result.task as Record<string, unknown> | undefined)?.id ?? "") || null;
    const status = result.message ? "completed" : String((result.status as Record<string, unknown> | undefined)?.state ?? result.status ?? "submitted").toLowerCase();
    const normalizedStatus = status.includes("completed") || status === "ok" ? "completed" : status.includes("failed") ? "failed" : status.includes("cancel") ? "cancelled" : status.includes("input") ? "input_required" : status.includes("work") || status.includes("running") ? "working" : "submitted";
    const { data: run, error } = await admin.from("trustlayer_agent_goal_runs").update({
      remote_task_id: remoteTaskId, status: normalizedStatus,
      result, updated_at: new Date().toISOString(),
    }).eq("id", reservedRun.id).eq("owner_user_id", user.id).select("*").single();
    if (error || !run) return NextResponse.json({ error: "Agent accepted the task, but Jasnyx could not update the reserved execution record. Do not blindly resend; inspect the external runtime first." }, { status: 502 });
    await admin.from("trustlayer_agent_goal_matches").update({ status: "selected", updated_at: new Date().toISOString() }).eq("id", match.id);
    await admin.from("trustlayer_agent_goals").update({ selected_match_id: match.id, status: normalizedStatus === "completed" ? "completed" : "engaged", updated_at: new Date().toISOString() }).eq("id", id).eq("owner_user_id", user.id);
    return NextResponse.json({ run, result, authority: { taskDispatch: true, financialAuthorization: false, walletSigning: false } }, { status: 201 });
  } catch (error) {
    await admin.from("trustlayer_agent_goal_runs").update({ status: "unknown", result: { dispatch_state: "unknown", error: error instanceof Error ? error.message : "External agent dispatch failed.", instruction: "Inspect the remote runtime before creating a new dispatch." }, updated_at: new Date().toISOString() }).eq("id", reservedRun.id).eq("owner_user_id", user.id);
    return NextResponse.json({ error: error instanceof Error ? error.message : "External agent dispatch failed.", retry: "Do not automatically resubmit. Inspect the remote runtime first; the request may have been accepted before the connection failed." }, { status: 502 });
  }
}
