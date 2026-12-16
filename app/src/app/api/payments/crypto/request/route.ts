import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import { createCryptoPaymentRequest } from "@/lib/payments/crypto-payment-requests";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  try {
    const body = await request.json();
    const dealId = String(body.dealId || "");
    const milestoneIndex = Number(body.milestoneIndex ?? 0);
    if (!dealId) return NextResponse.json({ error: "dealId is required." }, { status: 400 });
    const paymentRequest = await createCryptoPaymentRequest({ dealId, milestoneIndex, createdBy: user.id, idempotencyKey: request.headers.get("idempotency-key") || body.idempotencyKey || null });
    return NextResponse.json({ paymentRequest }, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Unable to create payment request." }, { status: 400 });
  }
}
