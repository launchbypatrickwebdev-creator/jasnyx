import type { Connection, ParsedTransactionWithMeta, SignatureStatus } from "@solana/web3.js";
import { withSolanaRpc } from "@/lib/network/rpc-manager";

/** Provider- and chain-neutral contract. Other networks can implement status/finality semantics without changing deal lifecycle code. */
export interface NetworkAdapter<TStatus = unknown, TTransaction = unknown> {
  readonly network: string;
  getTransactionStatus(signature: string): Promise<TStatus | null>;
  getTransaction(signature: string): Promise<TTransaction | null>;
  getCurrentHeight?(): Promise<number>;
  isFinalized(status: TStatus | null): boolean;
}

export const solanaNetworkAdapter: NetworkAdapter<SignatureStatus, ParsedTransactionWithMeta> = {
  network: "solana",
  getTransactionStatus: (signature) => withSolanaRpc(async (connection: Connection) => {
    const result = await connection.getSignatureStatuses([signature], { searchTransactionHistory: true });
    return result.value[0] ?? null;
  }, (status) => status === null),
  getTransaction: (signature) => withSolanaRpc((connection) => connection.getParsedTransaction(signature, { commitment: "finalized", maxSupportedTransactionVersion: 0 }), (transaction) => transaction === null),
  getCurrentHeight: () => withSolanaRpc((connection) => connection.getSlot("finalized")),
  isFinalized: (status) => Boolean(status && !status.err && status.confirmationStatus === "finalized"),
};
