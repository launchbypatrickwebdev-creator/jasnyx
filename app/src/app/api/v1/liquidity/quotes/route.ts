import { NextResponse } from "next/server";
import { PartnerApiError, fromCaught } from "@/lib/api/errors";
import { guardPartner, withRateHeaders, finishLog } from "@/lib/api/partner-guard";
import { createLiquidityQuote } from "@/lib/liquidity/router";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const path = "/v1/liquidity/quotes";
  const guarded = await guardPartner(request, ["liquidity:quote"], path);
  if (guarded instanceof NextResponse) return guarded;
  const { ctx, requestId, rateHeaders } = guarded;
  try {
    const idempotencyKey = request.headers.get("idempotency-key");
    if (!idempotencyKey) throw new PartnerApiError("INVALID_REQUEST", "Idempotency-Key header is required for liquidity quote creation.", 400);
    const body = await request.json().catch(() => { throw new PartnerApiError("INVALID_REQUEST", "Request body must be valid JSON.", 400); });
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new PartnerApiError("INVALID_REQUEST", "Request body must be a JSON object.", 400);
    const quote = await createLiquidityQuote({
      partnerId: ctx.partnerId,
      inputAssetCode: String(body.inputAssetCode || ""),
      outputAssetCode: String(body.outputAssetCode || ""),
      amountInBaseUnits: String(body.amountInBaseUnits || ""),
      slippageBps: Number(body.slippageBps),
      idempotencyKey,
    });
    finishLog({ partnerId: ctx.partnerId, requestId, method: "POST", path, status: 200, environment: ctx.environment });
    return withRateHeaders(NextResponse.json({ ...quote, request_id: requestId, environment: ctx.environment }), rateHeaders);
  } catch (error) {
    const mapped = /no liquidity providers|all configured liquidity providers/i.test(error instanceof Error ? error.message : "")
      ? new PartnerApiError("INTERNAL", "Liquidity quote providers are temporarily unavailable.", 503)
      : error;
    finishLog({ partnerId: ctx.partnerId, requestId, method: "POST", path, status: mapped instanceof PartnerApiError ? mapped.status : 400, environment: ctx.environment });
    return fromCaught(mapped, requestId);
  }
}
