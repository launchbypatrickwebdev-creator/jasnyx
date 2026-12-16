import { NextResponse } from "next/server";
import { FIAT_CURRENCIES, getFiatCountryRegistry } from "@/lib/settlement/currencies";
import { FIAT_PAYMENT_METHODS, FIAT_PROVIDER_CATALOG } from "@/lib/settlement/registry";

export const runtime = "nodejs";

/** Public, non-secret catalogue. It never starts a payment or exposes credentials. */
export async function GET() {
  return NextResponse.json({
    customerTransactionsEnabled: FIAT_PROVIDER_CATALOG.some((provider) => provider.status === "enabled" && provider.customerLaunchEnabled),
    launchStatus: "locked_pending_provider_finalization",
    methods: FIAT_PAYMENT_METHODS,
    currencies: FIAT_CURRENCIES,
    countries: getFiatCountryRegistry(FIAT_PROVIDER_CATALOG.map((provider) => ({ provider: provider.id, methodCoverage: provider.methodCoverage }))),
    providers: FIAT_PROVIDER_CATALOG,
  }, { headers: { "Cache-Control": "no-store" } });
}
