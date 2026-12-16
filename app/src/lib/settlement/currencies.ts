export type SupportedFiatCurrency = {
  code: string;
  label: string;
  minorUnits: number;
  countryCodes: string[];
  /** Candidate in the shared currency catalogue; not a promise of provider availability. */
  enabled: boolean;
  providerReviewRequired: boolean;
};

/**
 * Jasnyx's currency catalogue is intentionally multi-currency.
 * These are candidate currencies observed in provider coverage documentation,
 * not universal guarantees for every country, method, collection or payout.
 * Every candidate remains review-gated until the selected provider confirms
 * the exact country/currency/operation/method combination.
 */
export const FIAT_CURRENCIES: SupportedFiatCurrency[] = [
  { code: "NGN", label: "Nigerian naira", minorUnits: 2, countryCodes: ["NG"], enabled: false, providerReviewRequired: true },
  { code: "USD", label: "US dollar", minorUnits: 2, countryCodes: ["US", "NG"], enabled: false, providerReviewRequired: true },
  { code: "EUR", label: "Euro", minorUnits: 2, countryCodes: ["AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK"], enabled: false, providerReviewRequired: true },
  { code: "GBP", label: "Pound sterling", minorUnits: 2, countryCodes: ["GB"], enabled: false, providerReviewRequired: true },
  { code: "GHS", label: "Ghanaian cedi", minorUnits: 2, countryCodes: ["GH"], enabled: false, providerReviewRequired: true },
  { code: "KES", label: "Kenyan shilling", minorUnits: 2, countryCodes: ["KE"], enabled: false, providerReviewRequired: true },
  { code: "MWK", label: "Malawian kwacha", minorUnits: 2, countryCodes: ["MW"], enabled: false, providerReviewRequired: true },
  { code: "SLL", label: "Sierra Leonean leone", minorUnits: 2, countryCodes: ["SL"], enabled: false, providerReviewRequired: true },
  { code: "TZS", label: "Tanzanian shilling", minorUnits: 2, countryCodes: ["TZ"], enabled: false, providerReviewRequired: true },
  { code: "UGX", label: "Ugandan shilling", minorUnits: 0, countryCodes: ["UG"], enabled: false, providerReviewRequired: true },
  { code: "XAF", label: "Central African CFA franc", minorUnits: 0, countryCodes: ["CM"], enabled: false, providerReviewRequired: true },
  { code: "XOF", label: "West African CFA franc", minorUnits: 0, countryCodes: ["CI", "SN"], enabled: false, providerReviewRequired: true },
  { code: "ZAR", label: "South African rand", minorUnits: 2, countryCodes: ["ZA"], enabled: false, providerReviewRequired: true },
  { code: "ZMW", label: "Zambian kwacha", minorUnits: 2, countryCodes: ["ZM"], enabled: false, providerReviewRequired: true },
  { code: "RWF", label: "Rwandan franc", minorUnits: 0, countryCodes: ["RW"], enabled: false, providerReviewRequired: true },
  { code: "EGP", label: "Egyptian pound", minorUnits: 2, countryCodes: ["EG"], enabled: false, providerReviewRequired: true },
];

export function getFiatCurrency(code: string) {
  return FIAT_CURRENCIES.find((currency) => currency.code === code.trim().toUpperCase()) ?? null;
}

export function isFiatCurrencyCandidate(code: string): boolean {
  return getFiatCurrency(code) !== null;
}


export function getFiatCountryRegistry(providerCapabilities: Array<{ provider: string; methodCoverage: Array<{ paymentMethod: string; countryCode: string; currency: string; operations: string[]; providerProduct: string; permissionsVerified: boolean }> }> = []) {
  const countryCodes = [...new Set(FIAT_CURRENCIES.flatMap((currency) => currency.countryCodes))].sort();
  return countryCodes.map((countryCode) => {
    const currencies = FIAT_CURRENCIES.filter((currency) => currency.countryCodes.includes(countryCode));
    const methodCapabilities = providerCapabilities.flatMap((provider) => provider.methodCoverage
      .filter((coverage) => coverage.countryCode === countryCode)
      .map((coverage) => {
        const currency = currencies.find((candidate) => candidate.code === coverage.currency);
        return { provider: provider.provider, paymentMethod: coverage.paymentMethod, currency: coverage.currency, operations: coverage.operations, providerProduct: coverage.providerProduct, permissionsVerified: coverage.permissionsVerified, currencyEnabled: currency?.enabled === true };
      }));
    return { countryCode, currencies: currencies.map((currency) => ({ code: currency.code, minorUnits: currency.minorUnits, enabled: currency.enabled, providerReviewRequired: currency.providerReviewRequired })), methodCapabilities };
  });
}
