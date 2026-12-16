import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { requireJasnyxExternalAgent } from "@/lib/agents/external-auth";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const result = await requireJasnyxExternalAgent(request, "transaction:read");
  if ("response" in result) return result.response;
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from("trustlayer_agent_transactions")
    .select("id,transaction_code,buyer_agent_id,seller_agent_id,task,amount_usd,purpose,deliverable,acceptance_criteria,status,policy_decision,risk_level,deal_id,bridge_status,created_at,updated_at")
    .or(`buyer_agent_id.eq.${result.auth.agent_id},seller_agent_id.eq.${result.auth.agent_id}`)
    .order("created_at", { ascending: false }).limit(50);
  if (error) return NextResponse.json({ error: "Unable to load agent transactions." }, { status: 500 });
  return NextResponse.json({ transactions: data ?? [] });
}
