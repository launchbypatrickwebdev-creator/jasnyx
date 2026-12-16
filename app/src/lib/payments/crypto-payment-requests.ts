import { createHash } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { recordFinancialEvent } from "@/lib/network/financial-events";
import { getSolanaNetwork } from "@/lib/network/rpc-manager";
import { verifySolanaFinality } from "@/lib/network/finality";

export const STABLECOIN_ASSETS = ["USDC", "USDT", "EURC", "PYUSD", "USDS", "FDUSD"] as const;
export type StablecoinAsset = typeof STABLECOIN_ASSETS[number];

export async function createCryptoPaymentRequest(input: {
  dealId: string; milestoneIndex: number; createdBy: string; idempotencyKey?: string | null; amount?: string;
}) {
  const admin = createSupabaseAdminClient();
  const { data: deal, error } = await (admin as any).from("deals")
    .select("id,buyer_id,seller_id,rail,chain,settlement_adapter,asset_code,currency,amount,status")
    .eq("id", input.dealId).maybeSingle();
  if (error || !deal) throw new Error("Deal not found.");
  if (deal.buyer_id !== input.createdBy) throw new Error("Only the deal buyer can create a crypto payment request.");
  if (deal.rail !== "crypto") throw new Error("This payment request requires a crypto deal.");
  if (deal.chain && deal.chain !== "solana") throw new Error("This payment request currently supports Solana only.");
  if (deal.settlement_adapter && deal.settlement_adapter !== "solana_escrow") throw new Error("Atomic exchange and other settlement adapters require their own leg-specific payment workflow.");
  if (!["accepted", "awaiting_payment", "funded"].includes(String(deal.status))) throw new Error("The deal must be accepted before a stablecoin payment request can be created.");
  const assetCode = String(deal.asset_code || deal.currency || "").toUpperCase();
  if (!(STABLECOIN_ASSETS as readonly string[]).includes(assetCode)) throw new Error("This payment workflow currently supports registered stablecoin assets only.");
  if (!Number.isInteger(input.milestoneIndex) || input.milestoneIndex < 0 || input.milestoneIndex > 9) throw new Error("Invalid milestone index.");
  const { data: milestone } = await (admin as any).from("deal_milestones").select("amount").eq("deal_id", input.dealId).eq("milestone_index", input.milestoneIndex).maybeSingle();
  if (input.milestoneIndex > 0 && !milestone) throw new Error("The requested milestone does not exist on this deal.");
  const requestAmount = String(input.amount ?? milestone?.amount ?? deal.amount).trim();
  if (!/^\d+(\.\d+)?$/.test(requestAmount) || !/[1-9]/.test(requestAmount) || (requestAmount.split(".")[1]?.length ?? 0) > 18) throw new Error("Payment amount must be a positive decimal string with at most 18 decimal places.");
  if (input.idempotencyKey && (input.idempotencyKey.length < 8 || input.idempotencyKey.length > 255)) throw new Error("Idempotency key must contain 8–255 characters.");

  const { data: existing } = await (admin as any).from("trustlayer_crypto_payment_requests")
    .select("*").eq("deal_id", input.dealId).eq("milestone_index", input.milestoneIndex).maybeSingle();
  if (existing) {
    const normalize = (value: unknown) => { const [whole, fraction = ""] = String(value).split("."); return `${whole.replace(/^0+(?=\d)/, "")}.${fraction.replace(/0+$/, "")}`.replace(/\.$/, ""); };
    if (existing.asset_code !== assetCode || normalize(existing.amount) !== normalize(requestAmount)) throw new Error("An existing payment request conflicts with the current deal terms.");
    return existing;
  }
  const scopedIdempotencyKey = input.idempotencyKey
    ? createHash("sha256").update(`${input.dealId}:${input.milestoneIndex}:${input.idempotencyKey}`).digest("hex")
    : null;
  const { data, error: insertError } = await (admin as any).from("trustlayer_crypto_payment_requests").insert({
    deal_id: input.dealId, milestone_index: input.milestoneIndex, network: getSolanaNetwork(), asset_code: assetCode,
    amount: requestAmount, status: "requested", created_by: input.createdBy,
    idempotency_key: scopedIdempotencyKey, metadata: { authorization: "wallet_signature_required", settlement_adapter: "solana_escrow" },
  }).select("*").single();
  if (insertError || !data) throw new Error(`Payment request could not be created: ${insertError?.message || "unknown error"}`);
  await recordFinancialEvent({ eventType: "payment.requested", rail: "crypto", network: `solana-${getSolanaNetwork()}`, dealId: input.dealId, paymentRequestId: data.id, actorUserId: input.createdBy, payload: { assetCode, amount: requestAmount, milestoneIndex: input.milestoneIndex } });
  return data;
}

export async function getCryptoPaymentRequestStatus(input: { requestId: string; actorUserId: string }) {
  const admin = createSupabaseAdminClient();
  const { data: request, error } = await (admin as any).from("trustlayer_crypto_payment_requests").select("*").eq("id", input.requestId).maybeSingle();
  if (error || !request) throw new Error("Payment request not found.");
  const { data: deal } = await (admin as any).from("deals").select("buyer_id,seller_id").eq("id", request.deal_id).maybeSingle();
  if (!deal || (deal.buyer_id !== input.actorUserId && deal.seller_id !== input.actorUserId)) throw new Error("You are not a party to this payment request.");
  if (request.settlement_id) {
    const { data: settlement } = await (admin as any).from("crypto_settlements").select("funded,fund_tx_signature,onchain_status").eq("id", request.settlement_id).maybeSingle();
    const signature = String(settlement?.fund_tx_signature || request.transaction_signature || "");
    if (settlement?.funded && signature) {
      const finality = await verifySolanaFinality(signature);
      if (finality.finalized && request.status !== "finalized") {
        await recordFinancialEvent({ eventType: "payment.finalized", rail: "crypto", network: `solana-${getSolanaNetwork()}`, dealId: request.deal_id, paymentRequestId: request.id, signature, actorUserId: input.actorUserId, payload: { slot: finality.slot, finality: "finalized" } });
        await (admin as any).from("trustlayer_crypto_payment_requests").update({ status: "finalized", transaction_signature: signature }).eq("id", request.id);
        return { ...request, status: "finalized", transaction_signature: signature, finality };
      }
      if (finality.finalized) return { ...request, finality };
      if (request.status !== "confirmed" || request.transaction_signature !== signature) {
        await recordFinancialEvent({ eventType: "payment.confirmed", rail: "crypto", network: `solana-${getSolanaNetwork()}`, dealId: request.deal_id, paymentRequestId: request.id, signature, actorUserId: input.actorUserId, payload: { slot: finality.slot, commitment: "confirmed" } });
        await (admin as any).from("trustlayer_crypto_payment_requests").update({ status: "confirmed", transaction_signature: signature }).eq("id", request.id);
      }
      return { ...request, status: "confirmed", transaction_signature: signature, finality };
    }
  }
  return request;
}
