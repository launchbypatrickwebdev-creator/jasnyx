import { Transaction, VersionedTransaction } from "@solana/web3.js";

export async function assertAgentTransactionFirewall(
  transaction: Transaction | VersionedTransaction,
  context: { transactionId?: string | null; agentId?: string | null }
) {
  if (!context.transactionId && !context.agentId) return;
  if (!context.transactionId || !context.agentId) throw new Error("Agent transaction firewall context is incomplete; refusing wallet signing.");
  const serialized = transaction instanceof VersionedTransaction
    ? transaction.serialize()
    : transaction.serialize({ requireAllSignatures: false, verifySignatures: false });
  const serializedTransaction = Buffer.from(serialized).toString("base64");
  const inspect = async () => {
    const response = await fetch("/api/agent-network/security/firewall", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transactionId: context.transactionId, agentId: context.agentId, serializedTransaction }),
    });
    const result = await response.json().catch(() => ({}));
    return { response, result };
  };
  let { response, result } = await inspect();
  if (response.status === 202 && result.decision?.decision === "approval_required") {
    const programs = (result.decision.programIds || []).join("\n");
    const destinations = (result.decision.destinations || []).join("\n") || "None detected";
    const approved = window.confirm(
      `Jasnyx inspected this agent transaction.\n\nTransaction hash: ${result.decision.transactionHash}\n\nPrograms:\n${programs}\n\nDestinations:\n${destinations}\n\nYour wallet will show the final amount/details before signing. You can still cancel there.\n\nApprove this exact transaction for wallet signing?`
    );
    if (!approved) throw new Error("Owner declined the transaction approval request.");
    const approvalResponse = await fetch("/api/agent-network/security/approval", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transactionId: context.transactionId, transactionHash: result.decision.transactionHash }),
    });
    const approval = await approvalResponse.json().catch(() => ({}));
    if (!approvalResponse.ok || approval.approved !== true) throw new Error(approval.error || "Exact transaction approval could not be recorded.");
    ({ response, result } = await inspect());
  }
  if (!response.ok || result.decision?.allowed !== true) throw new Error(result.error || "Agent transaction was not approved by the transaction firewall.");
}
