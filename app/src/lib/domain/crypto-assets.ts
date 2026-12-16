/**
 * Load enabled assets from public.crypto_assets (DB), with code-level fallback
 * via assetMeta when the table is empty or the row is missing.
 */
import { PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } from "@solana/spl-token";
import { getSolanaNetwork } from "@/lib/network/rpc-manager";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import {
  assetMeta,
  isCryptoAssetCode,
  type CryptoAssetCode,
} from "@/lib/crypto/solana";

export type DbCryptoAsset = {
  code: string;
  name: string;
  asset_type: "native_sol" | "spl" | "nft" | string;
  mint: string | null;
  decimals: number;
  token_program: string | null;
  network: string;
  enabled: boolean;
};

export async function listEnabledCryptoAssets(
  network: string = getSolanaNetwork()
): Promise<DbCryptoAsset[]> {
  const admin = createSupabaseAdminClient();
  let q = admin
    .from("crypto_assets")
    .select(
      "code, name, asset_type, mint, decimals, token_program, network, enabled"
    )
    .eq("enabled", true);
  q = q.eq("network", network);
  const { data, error } = await q.order("code");
  if (error) throw new Error(`Crypto asset registry listing failed: ${error.message}`);
  return (data || []) as DbCryptoAsset[];
}

export type ResolvedAsset = {
  code: string;
  assetType: "native_sol" | "spl" | "nft";
  mint: PublicKey | null;
  decimals: number;
  tokenProgram: string | null;
  source: "db" | "fallback";
  registryVerified: boolean;
  network: string;
};

/** Prefer DB row; fall back to hardcoded assetMeta. */
export async function resolveCryptoAsset(
  code: string,
  network: string = getSolanaNetwork()
): Promise<ResolvedAsset> {
  const c = String(code || "").toUpperCase().trim();
  const admin = createSupabaseAdminClient();
  let q = admin
    .from("crypto_assets")
    .select("code, asset_type, mint, decimals, token_program, network, enabled")
    .eq("code", c)
    .limit(1);
  q = q.eq("network", network);
  const { data, error } = await q.maybeSingle();
  if (error) throw new Error(`Crypto asset registry lookup failed: ${error.message}`);

  if (data) {
    if (data.enabled !== true) throw new Error(`Asset ${c} is disabled for ${network}.`);
    const at = String(data.asset_type || "");
    if (!["native_sol", "spl", "nft"].includes(at)) throw new Error(`Asset ${c} has an unsupported registry asset type.`);
    if (!Number.isInteger(Number(data.decimals)) || Number(data.decimals) < 0 || Number(data.decimals) > 18) throw new Error(`Asset ${c} has invalid registry decimals.`);
    let mint: PublicKey | null = null;
    if (data.mint) {
      try { mint = new PublicKey(String(data.mint)); }
      catch { throw new Error(`Asset ${c} has an invalid mint address in the registry.`); }
    }
    if (at === "native_sol" && (c !== "SOL" || mint || data.token_program || Number(data.decimals) !== 9)) throw new Error(`Native SOL registry metadata is inconsistent.`);
    if (c === "SOL" && at !== "native_sol") throw new Error("SOL must be registered as native_sol.");
    if (c !== "SOL" && c !== "NFT" && at !== "spl") throw new Error(`Fungible asset ${c} must be registered as SPL.`);
    if (at === "spl" && (!mint || !data.token_program)) throw new Error(`SPL asset ${c} is missing its mint or token program in the registry.`);
    if (data.token_program && ![TOKEN_PROGRAM_ID.toBase58(), TOKEN_2022_PROGRAM_ID.toBase58()].includes(String(data.token_program))) throw new Error(`Asset ${c} uses an unsupported token program.`);
    const assetType: "native_sol" | "spl" | "nft" =
      at === "native_sol" || at === "nft" || at === "spl"
        ? (at as "native_sol" | "spl" | "nft")
        : c === "SOL"
          ? "native_sol"
          : "spl";
    return {
      code: c,
      assetType,
      mint,
      decimals: Number(data.decimals ?? 0),
      tokenProgram: data.token_program ? String(data.token_program) : null,
      source: "db",
      registryVerified: true,
      network,
    };
  }

  if (c === "NFT") {
    return {
      code: "NFT",
      assetType: "nft",
      mint: null,
      decimals: 0,
      tokenProgram: null,
      source: "fallback",
      registryVerified: false,
      network,
    };
  }
  if (!isCryptoAssetCode(c)) {
    throw new Error(`Unsupported asset: ${c}`);
  }
  const meta = assetMeta(c as CryptoAssetCode);
  return {
    code: c,
    assetType: meta.assetType === 0 ? "native_sol" : "spl",
    mint: meta.assetType === 0 ? null : meta.mint,
    decimals: meta.decimals,
    tokenProgram: null,
    source: "fallback",
    registryVerified: false,
    network,
  };
}
