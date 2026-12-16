import {
  canStartFiatCustomerTransaction, getFiatProvider, fiatProviders,
  type FiatOperation, type FiatPaymentMethod, type FiatSettlementRequest,
  type FiatPayoutRequest, type FiatRefundRequest, type FiatSettlementProvider, type FiatSettlementResult,
} from "@/lib/settlement/providers";
import { createFiatAttempt, persistFiatProviderResult, markFiatAttemptUncertain } from "@/lib/settlement/fiat-attempts";

function selectProvider(input: { providerName?: string; paymentMethod: FiatPaymentMethod; countryCode: string; currency: string; operation: FiatOperation }) {
  const candidates = input.providerName
    ? [getFiatProvider(input.providerName)].filter((provider): provider is FiatSettlementProvider => Boolean(provider))
    : [...fiatProviders.values()];
  const provider = candidates.find((candidate) => canStartFiatCustomerTransaction({ provider: candidate, paymentMethod: input.paymentMethod, countryCode: input.countryCode, currency: input.currency, operation: input.operation }));
  if (!provider) throw new Error(`No launch-enabled fiat provider supports ${input.operation} via ${input.paymentMethod} in ${input.countryCode}/${input.currency}.`);
  return provider;
}

/** Generic provider-neutral entry point. It fails closed while Flutterwave remains launch-locked. */
export async function startFiatCollection(input: FiatSettlementRequest & { providerName?: string }) {
  const provider = selectProvider({ providerName: input.providerName, paymentMethod: input.paymentMethod, countryCode: input.countryCode, currency: input.currency, operation: "collection" });
  const attempt = await createFiatAttempt({ dealId: input.dealId, provider: provider.name, operation: "collection", paymentMethod: input.paymentMethod, countryCode: input.countryCode, currency: input.currency, amount: input.amount, idempotencyKey: input.idempotencyKey || input.reference, reference: input.reference });
  if (attempt.replayed) return { provider: provider.name, providerReference: attempt.attempt.provider_reference, providerTransactionId: attempt.attempt.provider_transaction_id || undefined, status: attempt.attempt.provider_status, checkoutUrl: attempt.attempt.metadata?.checkoutUrl };
  let result: FiatSettlementResult;
  try { result = await provider.createCollection(input); }
  catch (error) { await markFiatAttemptUncertain({ attemptId: attempt.attempt.id, reason: error instanceof Error ? error.message : String(error) }); throw error; }
  await persistFiatProviderResult({ attemptId: attempt.attempt.id, result, operation: "collection" });
  return result;
}

export async function startFiatPayout(input: FiatPayoutRequest & { providerName?: string }) {
  const provider = selectProvider({ providerName: input.providerName, paymentMethod: input.paymentMethod, countryCode: input.countryCode, currency: input.currency, operation: "payout" });
  const attempt = await createFiatAttempt({ dealId: input.dealId, provider: provider.name, operation: "payout", paymentMethod: input.paymentMethod, countryCode: input.countryCode, currency: input.currency, amount: input.amount, idempotencyKey: input.idempotencyKey || input.reference, reference: input.reference });
  if (attempt.replayed) return { provider: provider.name, providerReference: attempt.attempt.provider_reference, providerTransactionId: attempt.attempt.provider_transaction_id || undefined, status: attempt.attempt.provider_status };
  let result: FiatSettlementResult;
  try { result = await provider.createPayout(input); }
  catch (error) { await markFiatAttemptUncertain({ attemptId: attempt.attempt.id, reason: error instanceof Error ? error.message : String(error) }); throw error; }
  await persistFiatProviderResult({ attemptId: attempt.attempt.id, result, operation: "payout" });
  return result;
}

export async function startFiatRefund(input: FiatRefundRequest & { amount: string; providerName: string; paymentMethod: FiatPaymentMethod; countryCode: string; currency: string }) {
  const provider = getFiatProvider(input.providerName);
  if (!provider || !canStartFiatCustomerTransaction({ provider, paymentMethod: input.paymentMethod, countryCode: input.countryCode, currency: input.currency, operation: "refund" })) {
    throw new Error("No launch-enabled provider is authorized to process this refund.");
  }
  const attempt = await createFiatAttempt({ dealId: input.dealId, provider: provider.name, operation: "refund", paymentMethod: input.paymentMethod, countryCode: input.countryCode, currency: input.currency, amount: input.amount, idempotencyKey: input.idempotencyKey || input.reference, reference: input.reference });
  if (attempt.replayed) return { provider: provider.name, providerReference: attempt.attempt.provider_reference, providerTransactionId: attempt.attempt.provider_transaction_id || undefined, status: attempt.attempt.provider_status };
  let result: FiatSettlementResult;
  try { result = await provider.createRefund(input); }
  catch (error) { await markFiatAttemptUncertain({ attemptId: attempt.attempt.id, reason: error instanceof Error ? error.message : String(error) }); throw error; }
  await persistFiatProviderResult({ attemptId: attempt.attempt.id, result, operation: "refund" });
  return result;
}
