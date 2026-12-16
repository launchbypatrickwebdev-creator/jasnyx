import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { verifySolanaFinality } from "@/lib/network/finality";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const signature = new URL(request.url).searchParams.get("signature") || "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,100}$/.test(signature)) return NextResponse.json({ error: "A valid Solana transaction signature is required." }, { status: 400 });
  const admin = createSupabaseAdminClient();
  const { data: settlement } = await (admin as any).from("crypto_settlements")
    .select("deal_id").or(`create_tx_signature.eq.${signature},fund_tx_signature.eq.${signature},release_tx_signature.eq.${signature},cancel_tx_signature.eq.${signature},refund_tx_signature.eq.${signature}`)
    .maybeSingle();
  if (!settlement) return NextResponse.json({ error: "Transaction signature is not linked to a Jasnyx settlement." }, { status: 404 });
  const { data: deal } = await (admin as any).from("deals").select("buyer_id,seller_id").eq("id", settlement.deal_id).maybeSingle();
  if (!deal || (deal.buyer_id !== user.id && deal.seller_id !== user.id)) return NextResponse.json({ error: "You are not a party to this settlement." }, { status: 403 });
  try {
    const result = await verifySolanaFinality(signature);
    return NextResponse.json(result, { status: result.finalized ? 200 : 202, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Finality verification failed." }, { status: 503 });
  }
}
