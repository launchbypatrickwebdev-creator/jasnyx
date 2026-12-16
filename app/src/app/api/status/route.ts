import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { probeSolanaRpcProviders, getSolanaNetwork, getSolanaRpcProviderCount } from "@/lib/network/rpc-manager";

export const dynamic = "force-dynamic";
export const revalidate = 0;

type ComponentState = "operational" | "degraded" | "outage";

type ComponentResult = {
  id: string;
  name: string;
  status: ComponentState;
  detail: string;
  latencyMs: number | null;
};

function overallOf(parts: ComponentResult[]): ComponentState {
  if (parts.some((p) => p.status === "outage")) return "outage";
  if (parts.some((p) => p.status === "degraded")) return "degraded";
  return "operational";
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function checkDatabase(): Promise<ComponentResult> {
  const started = Date.now();
  try {
    const admin = createSupabaseAdminClient();

    // Wrap so withTimeout always gets a real Promise (not PromiseLike)
    const { error } = await withTimeout(
      (async () => {
        const result = await admin
          .from("profiles")
          .select("id", { count: "exact", head: true });
        return { error: result.error };
      })(),
      4_000
    );

    const latencyMs = Date.now() - started;
    if (error) {
      return {
        id: "database",
        name: "Database & accounts",
        status: "outage",
        detail: "Unable to reach Jasnyx data store.",
        latencyMs,
      };
    }
    return {
      id: "database",
      name: "Database & accounts",
      status: latencyMs > 2_500 ? "degraded" : "operational",
      detail:
        latencyMs > 2_500
          ? "Responding slowly — login and deals may lag."
          : "Profiles, deals, and sessions are reachable.",
      latencyMs,
    };
  } catch {
    return {
      id: "database",
      name: "Database & accounts",
      status: "outage",
      detail: "Database check timed out or failed.",
      latencyMs: Date.now() - started,
    };
  }
}

async function checkSolana(): Promise<ComponentResult> {
  const started = Date.now();
  const cluster = getSolanaNetwork();
  const label = cluster === "mainnet-beta" ? "Solana mainnet" : "Solana Devnet";
  try {
    const probes = await probeSolanaRpcProviders();
    const healthy = probes.filter((probe) => probe.status === "healthy");
    const latencyMs = healthy.length ? Math.min(...healthy.map((probe) => probe.latencyMs)) : Date.now() - started;
    if (!healthy.length) return { id: "solana", name: `${label} settlement`, status: "outage", detail: `All ${getSolanaRpcProviderCount()} configured RPC providers are unavailable.`, latencyMs };
    const degraded = healthy.length < probes.length || latencyMs > 3_000;
    return { id: "solana", name: `${label} settlement`, status: degraded ? "degraded" : "operational", detail: `${healthy.length}/${probes.length} RPC providers healthy; best response ${latencyMs} ms.`, latencyMs };
  } catch (error) {
    return { id: "solana", name: `${label} settlement`, status: "outage", detail: error instanceof Error ? error.message : "Solana RPC check failed.", latencyMs: Date.now() - started };
  }
}

export async function GET() {
  const checkedAt = new Date().toISOString();
  const cluster = getSolanaNetwork();

  const [database, solana] = await Promise.all([
    checkDatabase(),
    checkSolana(),
  ]);

  const web: ComponentResult = {
    id: "web",
    name: "Jasnyx web",
    status: "operational",
    detail: "Status endpoint is serving this response.",
    latencyMs: 0,
  };

  const components = [web, database, solana];
  const overall = overallOf(components);

  return NextResponse.json(
    {
      overall,
      checkedAt,
      cluster,
      components,
      note:
        overall === "operational"
          ? "You can create deals, fund, and settle as usual."
          : overall === "degraded"
            ? "Core app works; some steps may be slower. Retry if a wallet action fails."
            : "A core dependency is down. Existing on-chain escrows remain non-custodial — funds are not held by Jasnyx.",
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}