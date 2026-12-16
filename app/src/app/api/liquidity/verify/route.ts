import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { verifyLiquidityExecution } from "@/lib/liquidity/execution";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const body = await request.json();
    const result = await verifyLiquidityExecution({ executionId: String(body.executionId || ""), ownerUserId: user.id, signature: String(body.signature || "") });
    return NextResponse.json(result, { status: result.status === "pending_finality" ? 202 : 200, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Liquidity verification failed." }, { status: 400 });
  }
}
