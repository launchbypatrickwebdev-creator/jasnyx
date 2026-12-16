import { NextResponse } from "next/server";
import { requireJasnyxExternalAgent } from "@/lib/agents/external-auth";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const result = await requireJasnyxExternalAgent(request, "transaction:read");
  if ("response" in result) return result.response;
  const { id } = await context.params;
  const admin = createSupabaseAdminClient();
  const { data, error } = await (admin as any).from("trustlayer_agent_transactions")
    .select("id,transaction_code,task,purpose,deliverable,acceptance_criteria,status,policy_decision,execution_status,execution_provider,execution_reference,deal_id,bridge_status,risk_level,created_at,updated_at")
    .eq("id", id)
    .or(`buyer_agent_id.eq.${result.auth.agent_id},seller_agent_id.eq.${result.auth.agent_id}`)
    .maybeSingle();
  if (error || !data) return NextResponse.json({ error: "Agent transaction not found or not accessible to this connection." }, { status: 404 });
  return NextResponse.json({ data, authority: { ownerDelegated: true, walletSignatureRequired: true, settlementExecutionAllowed: false } }, { headers: { "Cache-Control": "no-store" } });
}
