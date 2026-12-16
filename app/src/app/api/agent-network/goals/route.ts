import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await createSupabaseServerClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from("trustlayer_agent_goals").select("*")
    .eq("owner_user_id", user.id).order("updated_at", { ascending: false }).limit(100);
  if (error) return NextResponse.json({ error: "Agent Goals migration is not applied or goals are unavailable." }, { status: 503 });
  return NextResponse.json({ goals: data ?? [] });
}

export async function POST(request: Request) {
  const session = await createSupabaseServerClient();
  const { data: { user } } = await session.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const title = String(body.title ?? "").trim();
    const objective = String(body.objective ?? "").trim();
    const requirements = String(body.requirements ?? "").trim();
    const desiredOutcome = String(body.desiredOutcome ?? "").trim();
    const acceptanceCriteria = String(body.acceptanceCriteria ?? "").trim();
    const category = String(body.category ?? "general").trim().toLowerCase().slice(0, 80) || "general";
    const budget = body.budgetAmount === "" || body.budgetAmount == null ? null : Number(body.budgetAmount);
    const currency = String(body.budgetCurrency ?? "USD").trim().toUpperCase();
    const constraints = body.constraints && typeof body.constraints === "object" && !Array.isArray(body.constraints) ? body.constraints : {};
    if (title.length < 3 || title.length > 160 || objective.length < 10 || objective.length > 10000) return NextResponse.json({ error: "Enter a goal title and an objective of at least 10 characters." }, { status: 400 });
    if (budget !== null && (!Number.isFinite(budget) || budget <= 0)) return NextResponse.json({ error: "Budget must be a positive amount." }, { status: 400 });
    if (!/^[A-Z]{3,8}$/.test(currency)) return NextResponse.json({ error: "Enter a valid currency code." }, { status: 400 });
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.from("trustlayer_agent_goals").insert({
      owner_user_id: user.id, title, objective, requirements, desired_outcome: desiredOutcome,
      acceptance_criteria: acceptanceCriteria, category, budget_amount: budget,
      budget_currency: currency, constraints, status: "draft",
    }).select("*").single();
    if (error || !data) return NextResponse.json({ error: "Unable to create goal. Check the Agent Goals migration." }, { status: 503 });
    return NextResponse.json({ goal: data }, { status: 201 });
  } catch { return NextResponse.json({ error: "Invalid goal request." }, { status: 400 }); }
}
