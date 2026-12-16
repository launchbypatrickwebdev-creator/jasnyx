import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createLiquidityQuote } from "@/lib/liquidity/router";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const body = await request.json();
    const quote = await createLiquidityQuote({
      ownerUserId: user.id,
      dealId: body.dealId ? String(body.dealId) : null,
      legIndex: body.legIndex == null ? null : Number(body.legIndex),
      inputAssetCode: String(body.inputAssetCode || ""),
      outputAssetCode: String(body.outputAssetCode || ""),
      amountInBaseUnits: String(body.amountInBaseUnits || ""),
      slippageBps: Number(body.slippageBps),
      idempotencyKey: request.headers.get("idempotency-key"),
    });
    return NextResponse.json(quote, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Liquidity quote failed.";
    const status = /no liquidity providers|all configured liquidity providers/i.test(message) ? 503 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
