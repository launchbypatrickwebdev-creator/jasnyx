import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await createSupabaseServerClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const admin = createSupabaseAdminClient();
  const [goalResult, matchesResult, runsResult] = await Promise.all([
    admin.from("trustlayer_agent_goals").select("*").eq("id", id).eq("owner_user_id", user.id).maybeSingle(),
    admin.from("trustlayer_agent_goal_matches").select("*").eq("goal_id", id).order("match_score", { ascending: false }),
    admin.from("trustlayer_agent_goal_runs").select("*").eq("goal_id", id).eq("owner_user_id", user.id).order("created_at", { ascending: false }).limit(20),
  ]);
  if (goalResult.error || !goalResult.data) return NextResponse.json({ error: "Goal not found." }, { status: 404 });
  return NextResponse.json({ goal: goalResult.data, matches: matchesResult.data ?? [], runs: runsResult.data ?? [] });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await createSupabaseServerClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const admin = createSupabaseAdminClient();
    const { data: goal, error: goalError } = await admin.from("trustlayer_agent_goals").select("id,status,selected_match_id,linked_negotiation_id,linked_transaction_id").eq("id", id).eq("owner_user_id", user.id).maybeSingle();
    if (goalError || !goal) return NextResponse.json({ error: "Goal not found." }, { status: 404 });
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    const commercialFields = ["title", "objective", "requirements", "desiredOutcome", "acceptanceCriteria", "category", "budgetCurrency", "budgetAmount", "constraints", "selectedMatchId", "selectedBuyerAgentId"];
    if ((goal.linked_negotiation_id || goal.linked_transaction_id) && commercialFields.some((field) => body[field] !== undefined)) {
      return NextResponse.json({ error: "This goal is locked to its formal negotiation/transaction. Create a new goal to change the objective, budget or selected agents." }, { status: 409 });
    }
    const fields: Record<string, string> = { title: "title", objective: "objective", requirements: "requirements", desiredOutcome: "desired_outcome", acceptanceCriteria: "acceptance_criteria", category: "category", budgetCurrency: "budget_currency", constraints: "constraints" };
    for (const [source, target] of Object.entries(fields)) if (body[source] !== undefined) {
      const value = body[source];
      patch[target] = typeof value === "string" ? (source === "budgetCurrency" ? value.trim().toUpperCase() : source === "category" ? value.trim().toLowerCase().slice(0,80) : value.trim()) : value;
    }
    if (body.budgetAmount !== undefined) {
      const budget = body.budgetAmount === "" || body.budgetAmount === null ? null : Number(body.budgetAmount);
      if (budget !== null && (!Number.isFinite(budget) || budget <= 0)) return NextResponse.json({ error: "Budget must be a positive amount." }, { status: 400 });
      patch.budget_amount = budget;
    }
    if (body.title !== undefined && (String(body.title).trim().length < 3 || String(body.title).trim().length > 160)) return NextResponse.json({ error: "Goal title must be 3–160 characters." }, { status: 400 });
    if (body.objective !== undefined && (String(body.objective).trim().length < 10 || String(body.objective).trim().length > 10000)) return NextResponse.json({ error: "Goal objective must be 10–10,000 characters." }, { status: 400 });
    if (body.budgetCurrency !== undefined && !/^[A-Z]{3,8}$/.test(String(body.budgetCurrency).trim().toUpperCase())) return NextResponse.json({ error: "Enter a valid currency code." }, { status: 400 });
    if (body.constraints !== undefined && (!body.constraints || typeof body.constraints !== "object" || Array.isArray(body.constraints))) return NextResponse.json({ error: "Constraints must be a JSON object." }, { status: 400 });
    if (body.status !== undefined && ["draft","discovering","agent_selected","engaged","negotiating","in_progress","completed","paused","cancelled"].includes(String(body.status))) patch.status = body.status;
    if (body.selectedMatchId !== undefined) {
      if (goal.linked_negotiation_id || goal.linked_transaction_id) return NextResponse.json({ error: "The selected agent is locked after a formal negotiation or transaction has started. Create a new goal to change counterparties." }, { status: 409 });
      const matchId = body.selectedMatchId ? String(body.selectedMatchId) : null;
      if (matchId && matchId !== goal.selected_match_id) {
        const { data: activeRuns } = await admin.from("trustlayer_agent_goal_runs").select("id,status").eq("goal_id", id).in("status", ["submitted", "working", "input_required", "unknown"]).limit(1);
        if (activeRuns?.length) return NextResponse.json({ error: "An external task is still active or has an unknown outcome. Refresh or inspect it before changing the selected agent." }, { status: 409 });
      }
      if (matchId) {
        const { data: match } = await admin.from("trustlayer_agent_goal_matches").select("id,goal_id").eq("id", matchId).eq("goal_id", id).maybeSingle();
        if (!match) return NextResponse.json({ error: "Selected agent is not attached to this goal." }, { status: 400 });
        await admin.from("trustlayer_agent_goal_matches").update({ status: "discovered", updated_at: new Date().toISOString() }).eq("goal_id", id).neq("id", matchId);
        await admin.from("trustlayer_agent_goal_matches").update({ status: "selected", updated_at: new Date().toISOString() }).eq("id", matchId);
        patch.selected_match_id = matchId; patch.status = "agent_selected";
      } else {
        patch.selected_match_id = null;
        await admin.from("trustlayer_agent_goal_matches").update({ status: "discovered", updated_at: new Date().toISOString() }).eq("goal_id", id);
      }
    }
    if (body.selectedBuyerAgentId !== undefined) {
      const buyerId = body.selectedBuyerAgentId ? String(body.selectedBuyerAgentId) : null;
      if (buyerId) {
        const { data: buyer } = await admin.from("trustlayer_agents").select("id,agent_type,status").eq("id", buyerId).eq("owner_user_id", user.id).maybeSingle();
        if (!buyer || buyer.status !== "active" || buyer.agent_type === "seller") return NextResponse.json({ error: "Choose an active buyer-capable agent owned by your account." }, { status: 400 });
      }
      patch.selected_buyer_agent_id = buyerId;
    }
    const { data, error } = await admin.from("trustlayer_agent_goals").update(patch).eq("id", id).eq("owner_user_id", user.id).select("*").single();
    if (error || !data) return NextResponse.json({ error: "Unable to update goal." }, { status: 400 });
    return NextResponse.json({ goal: data });
  } catch { return NextResponse.json({ error: "Invalid goal update." }, { status: 400 }); }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await createSupabaseServerClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from("trustlayer_agent_goals").delete().eq("id", id).eq("owner_user_id", user.id).select("id").maybeSingle();
  if (error || !data) return NextResponse.json({ error: "Goal not found." }, { status: 404 });
  return NextResponse.json({ deleted: true, id });
}
