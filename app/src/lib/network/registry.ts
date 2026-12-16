import { solanaNetworkAdapter } from "@/lib/network/solana-adapter";
import { getSolanaRpcProviderCount, getSolanaNetwork } from "@/lib/network/rpc-manager";

export type NetworkCapability = {
  network: string;
  family: "solana" | "evm" | "xrpl" | "other";
  adapterImplemented: boolean;
  transactionRead: boolean;
  finalityVerification: boolean;
  settlementExecution: boolean;
  status: "enabled" | "configured" | "disabled";
  reason: string;
};

const adapters = new Map([[solanaNetworkAdapter.network, solanaNetworkAdapter]]);

export function getNetworkAdapter(network: string) {
  return adapters.get(String(network || "").toLowerCase()) ?? null;
}

export function getNetworkCapabilities(): NetworkCapability[] {
  const rpcReady = getSolanaRpcProviderCount() > 0;
  return [
    {
      network: "solana", family: "solana", adapterImplemented: true,
      transactionRead: rpcReady, finalityVerification: rpcReady,
      settlementExecution: true, status: rpcReady ? "enabled" : "configured",
      reason: `Initial settlement network; selected cluster is ${getSolanaNetwork()}. Program compatibility is still instruction/asset-specific.`,
    },
    {
      network: "ethereum", family: "evm", adapterImplemented: false,
      transactionRead: false, finalityVerification: false,
      settlementExecution: false, status: "disabled",
      reason: "Reserved adapter boundary only; no EVM RPC, signer, finality or settlement adapter is enabled.",
    },
    {
      network: "xrpl", family: "xrpl", adapterImplemented: false,
      transactionRead: false, finalityVerification: false,
      settlementExecution: false, status: "disabled",
      reason: "Institutional/network expansion target only; no XRPL transaction or settlement adapter is enabled.",
    },
  ];
}
