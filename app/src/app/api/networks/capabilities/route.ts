import { NextResponse } from "next/server";
import { getNetworkCapabilities } from "@/lib/network/registry";
import { getLiquidityProviderCapabilities } from "@/lib/liquidity/registry";
import { FIAT_PAYMENT_METHODS, FIAT_PROVIDER_CATALOG } from "@/lib/settlement/registry";
import { FIAT_CURRENCIES } from "@/lib/settlement/currencies";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    networks: getNetworkCapabilities(),
    liquidityProviders: getLiquidityProviderCapabilities(),
    fiat: {
      methods: FIAT_PAYMENT_METHODS,
      providers: FIAT_PROVIDER_CATALOG,
      currencies: FIAT_CURRENCIES,
      customerTransactionsEnabled: false,
      note: "Provider and corridor metadata is not contractual approval. Flutterwave remains launch-locked.",
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
