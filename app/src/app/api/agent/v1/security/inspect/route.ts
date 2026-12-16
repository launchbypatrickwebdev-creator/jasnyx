import { NextResponse } from "next/server";
import { requireJasnyxExternalAgent } from "@/lib/agents/external-auth";
import { evaluateAgentSolanaTransaction, recordFirewallDecision } from "@/lib/agents/transaction-firewall";
import { getSolanaNetwork } from "@/lib/network/rpc-manager";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** External runtimes can request inspection; this endpoint never signs or broadcasts. */
export async function POST(request: Request) {
  const result = await requireJasnyxExternalAgent(request, "security:inspect");
  if ("response" in result) return result.response;
  try {
    const body = await request.json();
    const transactionId = String(body.transactionId || "");
    const serializedTransaction = String(body.serializedTransaction || "");
    if (!transactionId || !serializedTransaction) return NextResponse.json({ error: "transactionId and serializedTransaction are required." }, { status: 400 });
    if (serializedTransaction.length > 1_500_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(serializedTransaction)) return NextResponse.json({ error: "Serialized transaction is invalid or exceeds the supported size." }, { status: 400 });
    const decision = await evaluateAgentSolanaTransaction({
      ownerUserId: result.auth.owner_user_id,
      agentId: result.auth.agent_id,
      transactionId,
      serializedTransaction,
    });
    await recordFirewallDecision({ ownerUserId: result.auth.owner_user_id, decision, network: `solana-${getSolanaNetwork()}`, transactionId });
    const status = decision.decision === "block" ? 403 : decision.decision === "approval_required" ? 202 : 200;
    return NextResponse.json({ decision, authority: { ownerDelegated: true, walletSignatureRequired: true, signedOrBroadcast: false } }, { status, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "External agent transaction inspection failed." }, { status: 400 });
  }
}
