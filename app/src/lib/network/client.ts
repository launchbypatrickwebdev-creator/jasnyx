import { Connection } from "@solana/web3.js";
import { DEVNET_RPC_URL } from "@/lib/crypto/solana";

const configured = (process.env.NEXT_PUBLIC_SOLANA_RPC_URLS || process.env.NEXT_PUBLIC_SOLANA_RPC_URL || DEVNET_RPC_URL)
  .split(",").map((value) => value.trim()).filter(Boolean);
const endpoints = [...new Set(configured)];
const connections = new Map<string, Connection>();
let proxyConnection: Connection | null = null;

function connectionFor(endpoint: string) {
  let connection = connections.get(endpoint);
  if (!connection) {
    connection = new Connection(endpoint, { commitment: "confirmed", confirmTransactionInitialTimeout: 60_000 });
    connections.set(endpoint, connection);
  }
  return connection;
}

/** Browser-side failover for transaction preparation, broadcast and confirmation. */
export function getSolanaClientConnection(): Connection {
  if (proxyConnection) return proxyConnection;
  const primary = endpoints[0];
  if (!primary) throw new Error("No public Solana RPC endpoint is configured.");
  const target = connectionFor(primary);
  proxyConnection = new Proxy(target, {
    get(connection, property) {
      const value = Reflect.get(connection, property, connection);
      if (typeof value !== "function" || String(property).startsWith("_") || property === "constructor") return value;
      return async (...args: unknown[]) => {
        let lastError: unknown;
        for (const endpoint of endpoints) {
          const candidate = connectionFor(endpoint);
          const method = (candidate as unknown as Record<PropertyKey, unknown>)[property];
          if (typeof method !== "function") throw new Error(`Unsupported Solana RPC method: ${String(property)}`);
          try { return await (method as (...methodArgs: unknown[]) => unknown).apply(candidate, args); }
          catch (error) {
            lastError = error;
            const message = error instanceof Error ? error.message : String(error);
            const transient = /fetch failed|network|timeout|timed out|429|502|503|504|ECONN|socket|blockhash not found|node is behind/i.test(message);
            if (!transient) throw error;
          }
        }
        throw lastError instanceof Error ? lastError : new Error("All configured browser Solana RPC endpoints failed.");
      };
    },
  });
  return proxyConnection;
}

export function getSolanaClientRpcEndpoints() { return [...endpoints]; }
