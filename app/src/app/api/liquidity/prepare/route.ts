import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { prepareLiquidityExecution } from "@/lib/liquidity/execution";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const body = await request.json();
    const result = await prepareLiquidityExecution({ quoteId: String(body.quoteId || ""), ownerUserId: user.id, walletAddress: String(body.walletAddress || "") });
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Liquidity transaction preparation failed." }, { status: 400 });
  }
}
