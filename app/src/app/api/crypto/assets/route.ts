import { NextResponse } from "next/server";
import { getAssetRegistry } from "@/lib/domain/asset-registry";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const assets = await getAssetRegistry();
    return NextResponse.json({ network: process.env.NEXT_PUBLIC_SOLANA_CLUSTER || "devnet", assets }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Asset registry unavailable." }, { status: 503 });
  }
}
