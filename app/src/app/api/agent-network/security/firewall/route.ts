import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { evaluateAgentSolanaTransaction, recordFirewallDecision } from "@/lib/agents/transaction-firewall";
import { getSolanaNetwork } from "@/lib/network/rpc-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const body = await request.json();
    const transactionId = String(body.transactionId || "");
    const agentId = String(body.agentId || "");
    const serializedTransaction = String(body.serializedTransaction || "");
    if (!transactionId || !agentId || !serializedTransaction) return NextResponse.json({ error: "transactionId, agentId and serializedTransaction are required." }, { status: 400 });
    if (serializedTransaction.length > 10_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(serializedTransaction)) return NextResponse.json({ error: "Serialized transaction is invalid or exceeds the supported size." }, { status: 400 });
    const decision = await evaluateAgentSolanaTransaction({ ownerUserId: user.id, agentId, transactionId, serializedTransaction });
    await recordFirewallDecision({ ownerUserId: user.id, decision, network: `solana-${getSolanaNetwork()}`, transactionId });
    if (decision.decision === "block") return NextResponse.json({ decision, error: "Transaction blocked by owner security policy." }, { status: 403 });
    if (decision.decision === "approval_required") return NextResponse.json({ decision, error: "Owner approval is required before wallet signing." }, { status: 202 });
    return NextResponse.json({ decision });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Transaction inspection failed." }, { status: 400 });
  }
}
