import type { FiatOperation, FiatPaymentMethod, FiatProvider, FiatProviderStatus } from "@/lib/settlement/providers";

export type FiatSettlementRecord = {
  dealId: string;
  provider: FiatProvider;
  paymentMethod: FiatPaymentMethod;
  operation: FiatOperation;
  countryCode: string;
  currency: string;
  amount: string;
  providerReference: string | null;
  providerTransactionId: string | null;
  collectionReference: string | null;
  payoutReference: string | null;
  providerStatus: FiatProviderStatus;
  settlementStatus: "not_started" | "collecting" | "collected" | "paying_out" | "settled" | "failed" | "refunded" | "reconciliation_required";
};

export type FiatAttemptStatus = "created" | "pending" | "successful" | "failed" | "cancelled" | "refunded" | "unknown";
export type FiatSettlementStatus = FiatSettlementRecord["settlementStatus"];

const ALLOWED_TRANSITIONS: Record<FiatSettlementStatus, FiatSettlementStatus[]> = {
  not_started: ["collecting", "failed", "reconciliation_required"],
  collecting: ["collected", "failed", "refunded", "reconciliation_required"],
  collected: ["paying_out", "settled", "refunded", "reconciliation_required"],
  paying_out: ["settled", "failed", "reconciliation_required"],
  settled: [], failed: ["collecting", "paying_out", "reconciliation_required"],
  refunded: [], reconciliation_required: ["collecting", "collected", "paying_out", "settled", "failed", "refunded"],
};

export function isProviderSuccess(status: FiatProviderStatus) { return status === "successful"; }
export function canTransitionFiatSettlement(from: FiatSettlementStatus, to: FiatSettlementStatus) { return from === to || ALLOWED_TRANSITIONS[from].includes(to); }
export function assertFiatSettlementTransition(from: FiatSettlementStatus, to: FiatSettlementStatus) {
  if (!canTransitionFiatSettlement(from, to)) throw new Error(`Illegal fiat settlement transition: ${from} → ${to}.`);
}

/** Map independently verified provider state to the Jasnyx attempt/settlement lifecycle. */
export function deriveFiatSettlementOutcome(input: { operation: FiatOperation; verified: boolean; providerStatus: FiatProviderStatus }): FiatSettlementStatus {
  if (!input.verified) return input.providerStatus === "failed" || input.providerStatus === "cancelled" ? "failed" : "reconciliation_required";
  if (input.operation === "collection") return input.providerStatus === "refunded" ? "refunded" : "collected";
  if (input.operation === "payout") return input.providerStatus === "successful" ? "settled" : "reconciliation_required";
  return input.providerStatus === "refunded" ? "refunded" : "reconciliation_required";
}
