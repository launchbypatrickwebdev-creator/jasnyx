import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { extractJasnyxExternalAgentTokenHash } from "@/lib/agents/external-auth";
export const dynamic = "force-dynamic";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const tokenHash = extractJasnyxExternalAgentTokenHash(request);
  if (!tokenHash) return NextResponse.json({ error: "A valid Jasnyx agent bearer credential is required." }, { status: 401 });
  const { id } = await params;
  try {
    const body = await request.json() as Record<string, unknown>;
    const action = String(body.action ?? "");
    const parsedAmount = body.amountUsd === undefined ? null : Number(body.amountUsd);
    const amount = parsedAmount !== null && Number.isFinite(parsedAmount) ? parsedAmount : null;
    const scopeNote = body.scopeNote === undefined ? null : String(body.scopeNote).trim();
    const rationale = String(body.rationale ?? "").trim().slice(0, 1000);
    const idempotencyKey = String(body.idempotencyKey ?? request.headers.get("Idempotency-Key") ?? "").trim();
    if (!idempotencyKey || idempotencyKey.length < 8 || idempotencyKey.length > 128) return NextResponse.json({ error: "A stable idempotency key is required." }, { status: 400 });
    if (action === "counter" && (!Number.isFinite(amount) || !scopeNote || scopeNote.length < 3 || scopeNote.length > 2000)) return NextResponse.json({ error: "Provide a valid counteroffer and scope note." }, { status: 400 });
    if (!["accept", "reject", "counter", "message"].includes(action)) return NextResponse.json({ error: "Unsupported negotiation action." }, { status: 400 });
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin.rpc("tl_agent_external_respond_negotiation", {
      p_token_hash: tokenHash,
      p_negotiation_id: id,
      p_action: action,
      p_amount_usd: amount,
      p_scope_note: scopeNote,
      p_rationale: rationale,
      p_idempotency_key: idempotencyKey,
    });
    if (error || !data) { const message = error?.message ?? "Unable to respond to negotiation."; const status = /credential|revoked|expired/i.test(message) ? 401 : /not permitted|not participant|not authorized/i.test(message) ? 403 : /rate limit/i.test(message) ? 429 : 400; return NextResponse.json({ error: message }, { status }); }
    return NextResponse.json(data, { status: action === "counter" ? 201 : 200 });
  } catch {
    return NextResponse.json({ error: "Invalid negotiation response." }, { status: 400 });
  }
}
