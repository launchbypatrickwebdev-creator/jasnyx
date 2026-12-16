import { flutterwaveProvider } from "@/lib/settlement/flutterwave";
import { getFiatProviderCapabilities, registerFiatProvider, type FiatPaymentMethod } from "@/lib/settlement/providers";

registerFiatProvider(flutterwaveProvider);

export const FIAT_PAYMENT_METHODS: Array<{ id: FiatPaymentMethod; label: string; description: string }> = [
  { id: "bank", label: "Bank", description: "Bank transfer and account-based payment providers" },
  { id: "card", label: "Card", description: "Independent card-processing providers" },
  { id: "mobile_pay", label: "Mobile Pay", description: "Mobile money and supported wallet providers" },
];

export const FIAT_PROVIDER_CATALOG = getFiatProviderCapabilities().map((capability) => ({
  id: capability.provider,
  name: capability.provider === "flutterwave" ? "Flutterwave" : capability.provider,
  methods: capability.paymentMethods,
  currencies: capability.currencies,
  countries: capability.countries,
  methodCoverage: capability.methodCoverage,
  customerLaunchEnabled: capability.customerLaunchEnabled,
  status: capability.status,
  firstPlannedProvider: capability.provider === "flutterwave",
  collectionCoverage: capability.collectionCoverage,
  payoutCoverage: capability.payoutCoverage,
}));

export function getFiatMethodProviders(method: FiatPaymentMethod) {
  return FIAT_PROVIDER_CATALOG.filter((provider) => provider.methods.includes(method));
}
