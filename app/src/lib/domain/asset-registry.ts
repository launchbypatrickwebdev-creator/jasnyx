import { getMint, TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { resolveCryptoAsset, listEnabledCryptoAssets, type ResolvedAsset } from "@/lib/domain/crypto-assets";
import { getSolanaConnection, getSolanaNetwork } from "@/lib/network/rpc-manager";

const KNOWN_FUNGIBLE_ASSETS = ["SOL", "USDC", "USDT", "EURC", "PYUSD", "USDS", "FDUSD"] as const;

export async function getAssetRegistry() {
  const network = getSolanaNetwork();
  const enabled = await listEnabledCryptoAssets(network);
  const byCode = new Map<string, ResolvedAsset>();
  for (const row of enabled) {
    const resolved = await resolveCryptoAsset(row.code, network);
    byCode.set(resolved.code, resolved);
  }
  for (const code of KNOWN_FUNGIBLE_ASSETS) {
    if (byCode.has(code)) continue;
    try { byCode.set(code, await resolveCryptoAsset(code, network)); }
    catch { /* A disabled registry row remains disabled; unavailable fallback metadata is omitted. */ }
  }
  return [...byCode.values()].map((asset) => ({
    ...asset,
    registryVerified: asset.registryVerified,
    onChainCompatibility: asset.assetType === "native_sol" ? "native" : "requires_mint_verification",
  }));
}

/** Verify SPL mint ownership and decimals against the configured token program before settlement preparation. */
export async function verifySplAssetMint(code: string) {
  const network = getSolanaNetwork();
  const asset = await resolveCryptoAsset(code, network);
  if (asset.assetType !== "spl" || !asset.mint) throw new Error(`${code} is not a configured SPL asset.`);
  const tokenProgram = asset.tokenProgram ? new PublicKey(asset.tokenProgram) : TOKEN_PROGRAM_ID;
  if (!tokenProgram.equals(TOKEN_PROGRAM_ID) && !tokenProgram.equals(TOKEN_2022_PROGRAM_ID)) throw new Error(`${code} uses a token program that Jasnyx does not support.`);
  const connection = getSolanaConnection();
  const mintAccount = await connection.getAccountInfo(asset.mint, "confirmed");
  if (!mintAccount) throw new Error(`${code} mint account is not present on the selected Solana cluster.`);
  if (!mintAccount.owner.equals(tokenProgram)) throw new Error(`${code} mint owner does not match its registered token program.`);
  const mintInfo = await getMint(connection, asset.mint, "confirmed", tokenProgram);
  if (!mintInfo.isInitialized) throw new Error(`${code} mint is not initialized.`);
  if (mintInfo.decimals !== asset.decimals) throw new Error(`${code} registry decimals do not match the on-chain mint.`);
  return { ...asset, tokenProgram: tokenProgram.toBase58(), registryVerified: asset.registryVerified, onChainVerified: true };
}
