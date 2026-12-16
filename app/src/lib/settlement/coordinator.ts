import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { verifySolanaFinality } from "@/lib/network/finality";

/** Read-only aggregation over the existing deal/settlement records. It never
 * writes a terminal deal state or treats a quote/webhook as settlement proof. */
export async function getDealSettlementOverview(input: { dealId: string; actorUserId: string }) {
  const admin = createSupabaseAdminClient();
  const { data: deal, error: dealError } = await (admin as any).from("deals")
    .select("id,deal_code,buyer_id,seller_id,rail,chain,settlement_adapter,status,asset_code,currency,amount,agreement_snapshot_hash,agent_transaction_id,updated_at")
    .eq("id", input.dealId).maybeSingle();
  if (dealError || !deal) throw new Error("Deal not found.");
  if (deal.buyer_id !== input.actorUserId && deal.seller_id !== input.actorUserId) throw new Error("You are not a party to this deal.");

  const [legsResult, cryptoResult, fiatSummaryResult, fiatAttemptsResult, paymentRequestsResult, liquidityResult, agentResult] = await Promise.all([
    (admin as any).from("deal_settlement_legs").select("*").eq("deal_id", input.dealId).order("leg_index"),
    (admin as any).from("crypto_settlements").select("*").eq("deal_id", input.dealId).order("milestone_index").order("ax_leg_index"),
    (admin as any).from("fiat_settlements").select("*").eq("deal_id", input.dealId).maybeSingle(),
    (admin as any).from("fiat_settlement_attempts").select("*").eq("deal_id", input.dealId).order("created_at", { ascending: false }),
    (admin as any).from("trustlayer_crypto_payment_requests").select("*").eq("deal_id", input.dealId).order("created_at", { ascending: false }),
    (admin as any).from("trustlayer_liquidity_executions").select("id,quote_id,network,wallet_address,status,transaction_signature,amount_in_base_units,amount_out_base_units,minimum_out_base_units,slot,created_at,updated_at").eq("deal_id", input.dealId).order("created_at", { ascending: false }),
    deal.agent_transaction_id
      ? (admin as any).from("trustlayer_agent_transactions").select("id,status,policy_decision,execution_status,bridge_status,risk_level,updated_at").eq("id", deal.agent_transaction_id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  const failures = [legsResult, cryptoResult, fiatSummaryResult, fiatAttemptsResult, paymentRequestsResult, liquidityResult, agentResult].filter((item) => item.error);
  if (failures.length) throw new Error(`Settlement overview is temporarily incomplete: ${failures.map((item) => item.error.message).join("; ")}`);
  const settlements: any[] = (cryptoResult.data ?? []) as any[];
  const signatures = Array.from(new Set<string>(settlements.map((row: any) => String(row.last_tx_signature || row.release_tx_signature || row.refund_tx_signature || row.cancel_tx_signature || row.fund_tx_signature || row.create_tx_signature || "").trim()).filter((signature: string) => Boolean(signature))));
  const finalityEntries = await Promise.all(signatures.map(async (signature) => {
    try { return [signature, await verifySolanaFinality(signature)] as const; }
    catch (error) { return [signature, { network: "solana", signature, finalized: false, slot: null, confirmations: null, reason: error instanceof Error ? error.message : "Finality provider unavailable." }] as const; }
  }));
  const finalityBySignature = Object.fromEntries(finalityEntries);

  return {
    deal: {
      id: deal.id, code: deal.deal_code, rail: deal.rail, chain: deal.chain,
      settlementAdapter: deal.settlement_adapter, status: deal.status,
      agreementSnapshotHash: deal.agreement_snapshot_hash, updatedAt: deal.updated_at,
    },
    legs: legsResult.data ?? [],
    crypto: {
      settlements: settlements.map((row: any) => {
        const signature = String(row.last_tx_signature || row.release_tx_signature || row.refund_tx_signature || row.cancel_tx_signature || row.fund_tx_signature || row.create_tx_signature || "").trim();
        return { ...row, finality: signature ? finalityBySignature[signature] ?? null : null };
      }),
      finalityBySignature,
      paymentRequests: paymentRequestsResult.data ?? [],
    },
    fiat: {
      summary: fiatSummaryResult.data ?? null,
      attempts: fiatAttemptsResult.data ?? [],
      amountsRemainSeparatedByCurrencyAndOperation: true,
    },
    liquidity: {
      executions: liquidityResult.data ?? [],
      note: "A finalized swap proves only the wallet asset conversion. It does not prove escrow funding or deal settlement.",
    },
    agent: agentResult.data ?? null,
    authority: {
      sourceOfTruth: "existing_deal_and_settlement_records",
      thisViewIsReadOnly: true,
      webhookReceiptIsNotPaymentProof: true,
      finalizedChainTransactionRequiredForCryptoSettlement: true,
      latestRecordedCryptoSignaturesCheckedAgainstFinalizedRpc: true,
      providerVerificationRequiredForFiatSettlement: true,
      noMixedAssetOrCurrencyAggregation: true,
    },
  };
}
