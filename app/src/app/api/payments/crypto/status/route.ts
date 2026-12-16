import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { getCryptoPaymentRequestStatus } from "@/lib/payments/crypto-payment-requests";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  const requestId = new URL(request.url).searchParams.get("requestId") || "";
  if (!requestId) return NextResponse.json({ error: "requestId is required." }, { status: 400 });
  try {
    const paymentRequest = await getCryptoPaymentRequestStatus({ requestId, actorUserId: user.id });
    return NextResponse.json({ paymentRequest }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to verify payment status." }, { status: 400 });
  }
}
