import { solanaNetworkAdapter } from "@/lib/network/solana-adapter";

export type FinalityResult = {
  network: string;
  signature: string;
  finalized: boolean;
  slot: number | null;
  confirmations: number | null;
  reason: string | null;
};

/** A confirmed transaction is not treated as final settlement until the network adapter reports finalized. */
export async function verifySolanaFinality(signature: string): Promise<FinalityResult> {
  const status = await solanaNetworkAdapter.getTransactionStatus(signature);
  if (!status) return { network: solanaNetworkAdapter.network, signature, finalized: false, slot: null, confirmations: null, reason: "Transaction is not yet visible to the configured RPC providers." };
  if (status.err) return { network: solanaNetworkAdapter.network, signature, finalized: false, slot: status.slot, confirmations: status.confirmations, reason: "Transaction failed on-chain." };
  if (!solanaNetworkAdapter.isFinalized(status)) return { network: solanaNetworkAdapter.network, signature, finalized: false, slot: status.slot, confirmations: status.confirmations, reason: "Transaction has not reached finalized commitment." };
  const transaction = await solanaNetworkAdapter.getTransaction(signature);
  if (!transaction) return { network: solanaNetworkAdapter.network, signature, finalized: false, slot: status.slot, confirmations: status.confirmations, reason: "Finalized transaction details are not yet available." };
  if (transaction.meta?.err) return { network: solanaNetworkAdapter.network, signature, finalized: false, slot: status.slot, confirmations: status.confirmations, reason: "Finalized transaction metadata reports an execution error." };
  return { network: solanaNetworkAdapter.network, signature, finalized: true, slot: status.slot, confirmations: status.confirmations, reason: null };
}
