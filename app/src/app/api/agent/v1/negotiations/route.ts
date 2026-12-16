import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { extractJasnyxExternalAgentTokenHash, requireJasnyxExternalAgent } from "@/lib/agents/external-auth";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const result = await requireJasnyxExternalAgent(request, "negotiation:read");
  if ("response" in result) return result.response;
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from("trustlayer_agent_negotiations")
    .select("id,status,instruction,task,purpose,deliverable,acceptance_criteria,budget_limit_usd,target_price_usd,settlement_intent,category,created_at,updated_at,offers:trustlayer_agent_negotiation_offers(id,round_number,amount_usd,scope_note,rationale,status,created_at),messages:trustlayer_agent_negotiation_messages(id,message_role,content,metadata,created_at)")
    .or(`buyer_agent_id.eq.${result.auth.agent_id},seller_agent_id.eq.${result.auth.agent_id}`)
    .order("created_at", { ascending: false }).limit(50);
  if (error) return NextResponse.json({ error: "Unable to load negotiations." }, { status: 500 });
  return NextResponse.json({ negotiations: data ?? [] });
}

export async function POST(request: Request) {
  const tokenHash = extractJasnyxExternalAgentTokenHash(request);
  if (!tokenHash) return NextResponse.json({ error: "A valid Jasnyx agent bearer credential is required." }, { status: 401 });
  try {
    const body = await request.json() as Record<string, unknown>;
    const sellerAgentId = String(body.sellerAgentId ?? "");
    const instruction = String(body.instruction ?? "").trim();
    const task = String(body.task ?? "").trim();
    const purpose = String(body.purpose ?? "").trim();
    const deliverable = String(body.deliverable ?? "").trim();
    const acceptanceCriteria = String(body.acceptanceCriteria ?? "").trim();
    const budget = Number(body.budgetLimitUsd);
    const target = Number(body.targetPriceUsd);
    const openingOffer = Number(body.openingOfferUsd);
    const category = String(body.category ?? "general").trim().toLowerCase().slice(0, 80) || "general";
    const idempotencyKey = String(body.idempotencyKey ?? request.headers.get("Idempotency-Key") ?? "").trim();
    const rawSettlementIntent = body.settlementIntent && typeof body.settlementIntent === "object" ? body.settlementIntent as Record<string, unknown> : null;
    let settlementIntent: Record<string, unknown> = { kind: "service_purchase" };
    if (rawSettlementIntent?.kind === "atomic_exchange") {
      const legA = rawSettlementIntent.legA && typeof rawSettlementIntent.legA === "object" ? rawSettlementIntent.legA as Record<string, unknown> : {};
      const legB = rawSettlementIntent.legB && typeof rawSettlementIntent.legB === "object" ? rawSettlementIntent.legB as Record<string, unknown> : {};
      const assetA = String(legA.assetCode ?? "").toUpperCase();
      const assetB = String(legB.assetCode ?? "").toUpperCase();
      const amountA = String(legA.amount ?? "");
      const amountB = String(legB.amount ?? "");
      const precisionA = assetA === "SOL" ? 9 : 6;
      const precisionB = assetB === "SOL" ? 9 : 6;
      if (!["SOL", "USDC"].includes(assetA) || !["SOL", "USDC"].includes(assetB) || assetA === assetB || !/^\d+(\.\d+)?$/.test(amountA) || !/^\d+(\.\d+)?$/.test(amountB) || Number(amountA) <= 0 || Number(amountB) <= 0 || (amountA.split(".")[1]?.length ?? 0) > precisionA || (amountB.split(".")[1]?.length ?? 0) > precisionB) {
        return NextResponse.json({ error: "Atomic exchange requires two explicit, different SOL/USDC legs with positive amounts." }, { status: 400 });
      }
      settlementIntent = { kind: "atomic_exchange", adapter: "solana_ax", legA: { assetCode: assetA, amount: amountA }, legB: { assetCode: assetB, amount: amountB } };
    } else if (rawSettlementIntent?.kind && rawSettlementIntent.kind !== "service_purchase") {
      return NextResponse.json({ error: "Unsupported settlement intent." }, { status: 400 });
    }
    const openingMessage = String(body.openingMessage ?? "I am submitting an opening proposal for this agreement.").trim();
    const rationale = String(body.rationale ?? "").trim();
    if (!sellerAgentId || instruction.length < 10 || task.length < 3 || purpose.length < 3 || deliverable.length < 3 || acceptanceCriteria.length < 3 || !Number.isFinite(budget) || !Number.isFinite(target) || !Number.isFinite(openingOffer) || budget <= 0 || target <= 0 || openingOffer <= 0 || target > budget || openingOffer > budget || idempotencyKey.length < 8 || idempotencyKey.length > 128) {
      return NextResponse.json({ error: "Provide a seller agent, complete agreement scope, valid budget and prices, and an idempotency key." }, { status: 400 });
    }
    const requestHash = createHash("sha256").update(JSON.stringify({ sellerAgentId, instruction, task, purpose, deliverable, acceptanceCriteria, budget, target, openingOffer, category, settlementIntent, openingMessage, rationale })).digest("hex");
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.rpc("tl_agent_external_create_negotiation", {
      p_token_hash: tokenHash,
      p_seller_agent_id: sellerAgentId,
      p_instruction: instruction,
      p_task: task,
      p_purpose: purpose,
      p_deliverable: deliverable,
      p_acceptance_criteria: acceptanceCriteria,
      p_budget_limit_usd: budget,
      p_target_price_usd: target,
      p_opening_offer_usd: openingOffer,
      p_category: category,
      p_settlement_intent: settlementIntent,
      p_idempotency_key: idempotencyKey,
      p_idempotency_hash: requestHash,
      p_opening_message: openingMessage,
      p_rationale: rationale,
    });
    if (error || !data) { const message = error?.message ?? "Unable to create negotiation."; const status = /credential|revoked|expired/i.test(message) ? 401 : /not permitted|not authorized|policy|approval/i.test(message) ? 403 : /rate limit/i.test(message) ? 429 : 400; return NextResponse.json({ error: message }, { status }); }
    return NextResponse.json(data, { status: (data as { replayed?: boolean }).replayed ? 200 : 201 });
  } catch {
    return NextResponse.json({ error: "Invalid external negotiation request." }, { status: 400 });
  }
}
