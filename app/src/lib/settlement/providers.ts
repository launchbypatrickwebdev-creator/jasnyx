import { getFiatCurrency } from "@/lib/settlement/currencies";
export type FiatProvider = "flutterwave" | "paystack" | "interswitch" | (string & {});
export type FiatPaymentMethod = "bank" | "card" | "mobile_pay";
export type FiatOperation = "collection" | "payout" | "refund";
export type FiatProviderStatus = "created" | "pending" | "successful" | "failed" | "cancelled" | "refunded" | "unknown";

export type FiatCustomer = { email: string; name?: string; phoneNumber?: string };
export type FiatSettlementRequest = {
  dealId: string;
  amount: string;
  currency: string;
  countryCode: string;
  paymentMethod: FiatPaymentMethod;
  reference: string;
  idempotencyKey?: string;
  customer: FiatCustomer;
  returnUrl: string;
  narration?: string;
  metadata?: Record<string, unknown>;
};
export type FiatPayoutRequest = {
  dealId: string;
  amount: string;
  currency: string;
  countryCode: string;
  paymentMethod: FiatPaymentMethod;
  reference: string;
  idempotencyKey?: string;
  beneficiary: { name: string; accountNumber: string; bankCode: string; email?: string };
  narration?: string;
  metadata?: Record<string, unknown>;
};
export type FiatRefundRequest = {
  dealId: string;
  providerTransactionId: string;
  amount?: string;
  reference: string;
  idempotencyKey?: string;
};
export type FiatSettlementResult = {
  provider: FiatProvider;
  providerReference: string;
  providerTransactionId?: string;
  status: FiatProviderStatus;
  checkoutUrl?: string;
  raw?: unknown;
};
export type FiatVerificationResult = {
  verified: boolean;
  status: FiatProviderStatus;
  reason: string | null;
  result: FiatSettlementResult;
};
export type FiatMethodCoverage = { paymentMethod: FiatPaymentMethod; countryCode: string; currency: string; operations: FiatOperation[]; providerProduct: string; permissionsVerified: boolean };

export type FiatProviderCapability = {
  provider: FiatProvider;
  paymentMethods: FiatPaymentMethod[];
  currencies: string[];
  countries: string[];
  /** Country/currency pairs documented for collection; still subject to account approval. */
  collectionCoverage: Array<{ countryCode: string; currency: string }>;
  /** Country/currency pairs documented for payout; distinct from collection coverage. */
  payoutCoverage: Array<{ countryCode: string; currency: string }>;
  /** Explicitly scoped coverage; broad currency/country lists are catalogue metadata only. */
  methodCoverage: FiatMethodCoverage[];
  collections: boolean;
  payouts: boolean;
  refunds: boolean;
  customerLaunchEnabled: boolean;
  status: "planned" | "sandbox" | "review_required" | "enabled" | "disabled";
};

export interface FiatSettlementProvider {
  readonly name: FiatProvider;
  readonly capability: FiatProviderCapability;
  createCollection(input: FiatSettlementRequest): Promise<FiatSettlementResult>;
  createPayout(input: FiatPayoutRequest): Promise<FiatSettlementResult>;
  createRefund(input: FiatRefundRequest): Promise<FiatSettlementResult>;
  getStatus(input: { operation: "collection" | "payout"; providerReference: string; providerTransactionId?: string }): Promise<FiatSettlementResult>;
  verifyCollection(input: { providerTransactionId: string; expectedReference: string; expectedCurrency: string; expectedAmount: string }): Promise<FiatVerificationResult>;
  verifyPayout(input: { providerTransactionId: string; expectedReference: string; expectedCurrency: string; expectedAmount: string }): Promise<FiatVerificationResult>;
  verifyWebhook(headers: Headers, rawBody: string): Promise<boolean>;
}

/** Provider adapters are registered independently of payment-method categories. */
export const fiatProviders = new Map<FiatProvider, FiatSettlementProvider>();
export function registerFiatProvider(provider: FiatSettlementProvider) {
  fiatProviders.set(provider.name, provider);
}
export function getFiatProvider(name: string) {
  return fiatProviders.get(name as FiatProvider) ?? null;
}
export function getFiatProviderCapabilities(): FiatProviderCapability[] {
  return [...fiatProviders.values()].map((provider) => ({ ...provider.capability }));
}

export function supportsFiatProviderOperation(input: {
  provider: FiatSettlementProvider;
  paymentMethod: FiatPaymentMethod;
  countryCode: string;
  currency: string;
  operation: FiatOperation;
}): boolean {
  const capability = input.provider.capability;
  if (!capability.paymentMethods.includes(input.paymentMethod)) return false;
  if (input.operation === "collection" && !capability.collections) return false;
  if (input.operation === "payout" && !capability.payouts) return false;
  if (input.operation === "refund" && !capability.refunds) return false;
  const code = input.currency.toUpperCase();
  const country = input.countryCode.toUpperCase();
  const currency = getFiatCurrency(code);
  if (!currency?.enabled || !currency.countryCodes.includes(country)) return false;
  const coverage = capability.methodCoverage || [];
  return coverage.some((item) => item.paymentMethod === input.paymentMethod && item.countryCode.toUpperCase() === country && item.currency.toUpperCase() === code && item.operations.includes(input.operation) && item.providerProduct.trim().length > 0 && item.permissionsVerified === true);
}


/** The provider may be integrated and sandbox-tested while all customer-facing actions remain locked. */
export function canStartFiatCustomerTransaction(input: { provider: FiatSettlementProvider; paymentMethod: FiatPaymentMethod; countryCode: string; currency: string; operation: FiatOperation }) {
  return input.provider.capability.status === "enabled" && input.provider.capability.customerLaunchEnabled === true && supportsFiatProviderOperation(input);
}
