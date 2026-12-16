import { Connection, type Commitment } from "@solana/web3.js";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";

export type SolanaNetwork = "devnet" | "mainnet-beta";
type ProviderState = { url: string; failures: number; lastFailureAt: number; lastSuccessAt: number; latencyMs: number | null };

const network = (process.env.NEXT_PUBLIC_SOLANA_CLUSTER === "mainnet-beta" ? "mainnet-beta" : "devnet") as SolanaNetwork;
const fallback = network === "mainnet-beta" ? "https://api.mainnet-beta.solana.com" : "https://api.devnet.solana.com";
const configured = ((network === "mainnet-beta" ? process.env.SOLANA_MAINNET_RPC_URLS : process.env.SOLANA_DEVNET_RPC_URLS) || process.env.SOLANA_RPC_URLS || process.env.SOLANA_RPC_URL || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || fallback)
  .split(",").map((value) => value.trim()).filter(Boolean);
const providers: ProviderState[] = [...new Set(configured)].map((url) => ({ url, failures: 0, lastFailureAt: 0, lastSuccessAt: 0, latencyMs: null }));
const connectionCache = new Map<string, Connection>();
const COMMITMENT: Commitment = "confirmed";
const lastHealthWriteAt = new Map<string, number>();

function orderedProviders() {
  return [...providers].sort((a, b) => {
    const aCooling = a.failures > 0 && Date.now() - a.lastFailureAt < Math.min(60_000, 2 ** a.failures * 1_000);
    const bCooling = b.failures > 0 && Date.now() - b.lastFailureAt < Math.min(60_000, 2 ** b.failures * 1_000);
    if (aCooling !== bCooling) return aCooling ? 1 : -1;
    if (a.failures !== b.failures) return a.failures - b.failures;
    return (a.latencyMs ?? Number.MAX_SAFE_INTEGER) - (b.latencyMs ?? Number.MAX_SAFE_INTEGER);
  });
}


function safeProviderLabel(url: string) {
  try {
    const parsed = new URL(url);
    return `${parsed.protocol}//${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}`;
  } catch { return "configured Solana RPC"; }
}

function connectionFor(provider: ProviderState) {
  let connection = connectionCache.get(provider.url);
  if (!connection) {
    connection = new Connection(provider.url, { commitment: COMMITMENT, confirmTransactionInitialTimeout: 30_000 });
    connectionCache.set(provider.url, connection);
  }
  return connection;
}

async function persistHealth(provider: ProviderState, status: "healthy" | "degraded" | "unavailable", latencyMs: number | null, error?: string) {
  const lastWrite = lastHealthWriteAt.get(provider.url) ?? 0;
  if (Date.now() - lastWrite < 15_000) return;
  lastHealthWriteAt.set(provider.url, Date.now());
  try {
    const admin = createSupabaseAdminClient();
    await (admin as any).from("trustlayer_network_provider_health").upsert({
      network: `solana-${network}`, provider: provider.url, status, latency_ms: latencyMs,
      observed_at: new Date().toISOString(), metadata: error ? { last_error: error.slice(0, 300) } : {},
    }, { onConflict: "network,provider" });
  } catch (error) {
    // Health persistence is telemetry only; it must never become settlement authority.
    console.warn("[rpc-manager] health telemetry unavailable", error instanceof Error ? error.message : error);
  }
}

export async function withSolanaRpc<T>(operation: (connection: Connection) => Promise<T> | T, retryResult?: (result: T) => boolean): Promise<T> {
  if (providers.length === 0) throw new Error("No Solana RPC providers are configured.");
  const errors: string[] = [];
  let lastEmptyResult: T | undefined;
  let hasEmptyResult = false;
  const providerList = orderedProviders();
  for (const provider of providerList) {
    const started = Date.now();
    try {
      const result = await operation(connectionFor(provider));
      if (retryResult?.(result) && providerList.length > 1) {
        lastEmptyResult = result; hasEmptyResult = true;
        provider.failures += 1; provider.lastFailureAt = Date.now();
        void persistHealth(provider, "degraded", Date.now() - started, "Provider returned no matching chain result; trying the next RPC.");
        continue;
      }
      provider.failures = 0;
      provider.lastSuccessAt = Date.now();
      provider.latencyMs = Date.now() - started;
      void persistHealth(provider, "healthy", provider.latencyMs);
      return result;
    } catch (error) {
      provider.failures += 1;
      provider.lastFailureAt = Date.now();
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`${provider.url.replace(/^https?:\/\//, "").split("/")[0]}: ${message}`);
      void persistHealth(provider, "degraded", Date.now() - started, message);
    }
  }
  if (hasEmptyResult) return lastEmptyResult as T;
  throw new Error(`All configured Solana RPC providers failed: ${errors.join("; ")}`);
}

/** For code paths that need a Connection object; use withSolanaRpc for failover. */
export function getSolanaConnection(): Connection {
  const provider = orderedProviders()[0];
  if (!provider) throw new Error("No Solana RPC providers are configured.");
  const target = connectionFor(provider);
  // Route every public RPC method through the provider pool. This preserves the
  // Connection API used by existing routes while retrying against healthy RPCs.
  return new Proxy(target, {
    get(connection, property) {
      const value = Reflect.get(connection, property, connection);
      if (typeof value !== "function" || String(property).startsWith("_") || property === "constructor") return value;
      return (...args: unknown[]) => withSolanaRpc((candidate) => {
        const method = (candidate as unknown as Record<PropertyKey, unknown>)[property];
        if (typeof method !== "function") throw new Error(`Unsupported Solana RPC method: ${String(property)}`);
        return (method as (...methodArgs: unknown[]) => unknown).apply(candidate, args);
      }, (result: any) => {
        if (["getAccountInfo", "getParsedTransaction", "getTransaction"].includes(String(property))) return result === null;
        if (property === "getAccountInfoAndContext") return result?.value === null;
        if (property === "getSignatureStatuses") return Array.isArray(result?.value) && result.value.some((item: unknown) => item === null);
        if (property === "getParsedTransactions") return Array.isArray(result) && result.some((item: unknown) => item === null);
        return false;
      });
    },
  });
}

export function getSolanaNetwork(): SolanaNetwork { return network; }
export function getSolanaRpcProviderCount(): number { return providers.length; }

export async function probeSolanaRpcProviders() {
  return Promise.all(providers.map(async (provider) => {
    const started = Date.now();
    try {
      await connectionFor(provider).getLatestBlockhash("confirmed");
      provider.failures = 0; provider.lastSuccessAt = Date.now(); provider.latencyMs = Date.now() - started;
      await persistHealth(provider, "healthy", provider.latencyMs);
      return { provider: safeProviderLabel(provider.url), status: "healthy" as const, latencyMs: provider.latencyMs };
    } catch (error) {
      provider.failures += 1; provider.lastFailureAt = Date.now();
      const message = error instanceof Error ? error.message : String(error);
      await persistHealth(provider, "unavailable", Date.now() - started, message);
      return { provider: safeProviderLabel(provider.url), status: "unavailable" as const, latencyMs: Date.now() - started };
    }
  }));
}
