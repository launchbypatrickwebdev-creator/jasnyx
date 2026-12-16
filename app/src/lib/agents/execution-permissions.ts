import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { TRUSTLAYER_PROGRAM_ID } from "@/lib/crypto/solana";

/**
 * Enforce both the existing delegated grant and the owner's transaction-firewall
 * policy. This is a preparation boundary; the serialized transaction must still
 * be passed through /api/agent-network/security/firewall before wallet signing.
 */
export async function authorizeAgentDealExecution(input: {
  client: SupabaseClient;
  transactionId: string;
  scope: "deal:create" | "settlement:create" | "settlement:fund";
  assetCode: string;
  settlementType: "solana_escrow" | "solana_ax";
  walletAddress: string;
}): Promise<void> {
  const { data, error } = await input.client.rpc("tl_agent_authorize_execution", {
    p_transaction_id: input.transactionId,
    p_scope: input.scope,
    p_asset_code: input.assetCode.toUpperCase(),
    p_settlement_type: input.settlementType,
    p_wallet_address: input.walletAddress,
  });
  if (error || !data || (data as { allowed?: boolean }).allowed !== true) {
    throw new Error(error?.message || "Agent execution grant does not authorize this operation.");
  }

  const { data: auth } = await input.client.auth.getUser();
  const actorId = auth.user?.id;
  if (!actorId) throw new Error("Authenticated owner is required for the transaction firewall.");
  const admin = createSupabaseAdminClient();
  const { data: transaction, error: transactionError } = await (admin as any).from("trustlayer_agent_transactions")
    .select("id,owner_user_id,seller_owner_user_id,buyer_agent_id,seller_agent_id,policy_snapshot")
    .eq("id", input.transactionId).maybeSingle();
  if (transactionError || !transaction) throw new Error("Agent transaction could not be verified by the security engine.");
  const isBuyer = transaction.owner_user_id === actorId;
  const isSeller = transaction.seller_owner_user_id === actorId;
  if (!isBuyer && !isSeller) throw new Error("Authenticated owner is not a party to this agent transaction.");
  const agentId = isBuyer ? transaction.buyer_agent_id : transaction.seller_agent_id;
  const { data: securityPolicy, error: policyError } = await (admin as any).from("trustlayer_agent_security_policies")
    .select("allowed_program_ids,denied_program_ids")
    .eq("owner_user_id", actorId).eq("agent_id", agentId).maybeSingle();
  if (policyError || !securityPolicy) throw new Error("Owner must configure a transaction firewall policy for this agent before execution.");
  const programId = TRUSTLAYER_PROGRAM_ID.toBase58();
  const allowed = (securityPolicy.allowed_program_ids ?? []).map(String);
  const denied = (securityPolicy.denied_program_ids ?? []).map(String);
  if (denied.includes(programId) || !allowed.includes(programId)) throw new Error("Owner security policy does not allow the Jasnyx settlement program.");

}
