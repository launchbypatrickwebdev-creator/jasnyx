import { randomUUID } from "node:crypto";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { createSupabaseAdminClient } from "@/lib/db/supabase-admin";
import { resolveCryptoAsset } from "@/lib/domain/crypto-assets";
import { verifySplAssetMint } from "@/lib/domain/asset-registry";
import { getSolanaNetwork } from "@/lib/network/rpc-manager";
import { recordFinancialEvent } from "@/lib/network/financial-events";
import { getLiquidityProviders } from "@/lib/liquidity/registry";
import type { LiquidityProviderQuote } from "@/lib/liquidity/providers";
import { normalizeBaseUnits, normalizeSlippageBps, sortQuotesByOutput } from "@/lib/liquidity/validation.mjs";

const WRAPPED_SOL_MINT = "So11111111111111111111111111111111111111112";

async function resolveRouteAsset(code: string, network: string) {
  const asset = await resolveCryptoAsset(code, network);
  if (!asset.registryVerified) throw new Error(`${code} is not explicitly enabled in crypto_assets for ${network}; fallback metadata is not sufficient for liquidity routing.`);
  if (asset.assetType === "nft") throw new Error("NFTs cannot be routed through the fungible-token liquidity router.");
  if (asset.assetType === "native_sol") return { code: asset.code, mint: WRAPPED_SOL_MINT, decimals: asset.decimals, tokenProgram: TOKEN_PROGRAM_ID.toBase58() };
  const verified = await verifySplAssetMint(asset.code);
  if (verified.tokenProgram !== TOKEN_PROGRAM_ID.toBase58()) {
    throw new Error(`${asset.code} uses Token-2022. This swap-to-escrow route currently admits classic SPL Token Program mints only.`);
  }
  return { code: asset.code, mint: verified.mint!.toBase58(), decimals: verified.decimals, tokenProgram: verified.tokenProgram };
}

export async function assertDealRouteAccess(input: { dealId?: string | null; legIndex?: number | null; ownerUserId: string }) {
  if (!input.dealId) return null;
  const admin = createSupabaseAdminClient();
  const { data: deal, error } = await (admin as any).from("deals")
    .select("id,buyer_id,seller_id,rail,chain,settlement_adapter,status,asset_code,currency")
    .eq("id", input.dealId).maybeSingle();
  if (error || !deal) throw new Error("Deal not found.");
  if (deal.buyer_id !== input.ownerUserId && deal.seller_id !== input.ownerUserId) throw new Error("You are not a party to this deal.");
  if (deal.rail !== "crypto" || (deal.chain && deal.chain !== "solana")) throw new Error("Liquidity routing is currently available only for Solana crypto deals.");
  if (!["accepted", "awaiting_payment"].includes(String(deal.status))) throw new Error("Liquidity routing is only available before the relevant settlement leg is funded.");
  if (deal.settlement_adapter && !["solana_escrow", "solana_ax"].includes(String(deal.settlement_adapter))) throw new Error("This settlement adapter does not support the current Solana liquidity workflow.");
  const legIndex = Number(input.legIndex ?? 0);
  if (deal.settlement_adapter === "solana_ax") {
    if (![0, 1].includes(legIndex)) throw new Error("Atomic exchange liquidity routing requires legIndex 0 or 1.");
    const { data: leg, error: legError } = await (admin as any).from("deal_settlement_legs")
      .select("leg_index,party_role,asset_code").eq("deal_id", input.dealId).eq("leg_index", legIndex).maybeSingle();
    if (legError || !leg) throw new Error("The requested atomic-exchange settlement leg was not found.");
    const isBuyer = deal.buyer_id === input.ownerUserId;
    if ((leg.party_role === "buyer" && !isBuyer) || (leg.party_role === "seller" && isBuyer)) throw new Error("Only the owner of the selected settlement leg may prepare its funding route.");
    return { deal, legIndex, targetAssetCode: String(leg.asset_code).toUpperCase() };
  }
  if (deal.buyer_id !== input.ownerUserId) throw new Error("Only the buyer can prepare the one-leg escrow funding route.");
  return { deal, legIndex: 0, targetAssetCode: String(deal.asset_code || deal.currency || "").toUpperCase() };
}


function validateProviderQuote(providerId: string, quote: LiquidityProviderQuote, expected: { inputMint: string; outputMint: string; amount: string; slippageBps: number }) {
  if (quote.provider !== providerId) throw new Error(`Provider ${providerId} returned a mismatched provider identity.`);
  if (quote.inputMint !== expected.inputMint || quote.outputMint !== expected.outputMint) throw new Error(`Provider ${providerId} returned a mismatched asset pair.`);
  if (normalizeBaseUnits(quote.amountInBaseUnits, "Provider input amount") !== expected.amount) throw new Error(`Provider ${providerId} returned a mismatched input amount.`);
  if (Number(quote.slippageBps) !== expected.slippageBps) throw new Error(`Provider ${providerId} returned a mismatched slippage setting.`);
  const output = BigInt(normalizeBaseUnits(quote.amountOutBaseUnits, "Provider output amount"));
  const minimum = BigInt(normalizeBaseUnits(quote.minimumOutBaseUnits, "Provider minimum output"));
  if (minimum > output) throw new Error(`Provider ${providerId} returned a minimum output above its quoted output.`);
  if (quote.priceImpactPct != null && (!Number.isFinite(Number(quote.priceImpactPct)) || Number(quote.priceImpactPct) < 0)) throw new Error(`Provider ${providerId} returned an invalid price-impact value.`);
}

function quoteMatchesRequest(existing: any, input: { inputAssetCode: string; outputAssetCode: string; amount: string; slippageBps: number; dealId?: string | null; legIndex?: number | null; network: string }) {
  return existing.input_asset_code === input.inputAssetCode && existing.output_asset_code === input.outputAssetCode && existing.amount_in_base_units === input.amount && Number(existing.slippage_bps) === input.slippageBps && existing.deal_id === (input.dealId ?? null) && existing.leg_index === (input.legIndex ?? null) && existing.network === input.network;
}

function normalizeSavedQuote(row: any) {
  return {
    id: row.id, provider: row.provider, inputAssetCode: row.input_asset_code,
    outputAssetCode: row.output_asset_code, amountInBaseUnits: row.amount_in_base_units,
    amountOutBaseUnits: row.amount_out_base_units, minimumOutBaseUnits: row.minimum_out_base_units,
    slippageBps: row.slippage_bps, priceImpactPct: row.price_impact_pct,
    expiresAt: row.expires_at, status: row.status,
  };
}

export async function createLiquidityQuote(input: {
  ownerUserId?: string | null;
  partnerId?: string | null;
  dealId?: string | null;
  legIndex?: number | null;
  inputAssetCode: string;
  outputAssetCode: string;
  amountInBaseUnits: string;
  slippageBps: number;
  idempotencyKey?: string | null;
}) {
  if (!input.ownerUserId && !input.partnerId) throw new Error("An authenticated owner or Partner API context is required.");
  const network = getSolanaNetwork();
  const amount = normalizeBaseUnits(input.amountInBaseUnits, "Input amount");
  const slippageBps = normalizeSlippageBps(input.slippageBps);
  const inputAssetCode = input.inputAssetCode.toUpperCase().trim();
  const outputAssetCode = input.outputAssetCode.toUpperCase().trim();
  if (!inputAssetCode || !outputAssetCode || inputAssetCode === outputAssetCode) throw new Error("Choose two different registered assets.");
  const dealContext = input.ownerUserId ? await assertDealRouteAccess({ dealId: input.dealId, legIndex: input.legIndex, ownerUserId: input.ownerUserId }) : null;
  if (dealContext && dealContext.targetAssetCode !== outputAssetCode) throw new Error("The route output asset must match the selected deal settlement leg asset.");
  const [inputAsset, outputAsset] = await Promise.all([
    resolveRouteAsset(inputAssetCode, network),
    resolveRouteAsset(outputAssetCode, network),
  ]);
  const admin = createSupabaseAdminClient();
  if (input.idempotencyKey) {
    if (input.idempotencyKey.length < 8 || input.idempotencyKey.length > 255) throw new Error("Idempotency key must contain 8–255 characters.");
    let existingQuery = (admin as any).from("trustlayer_liquidity_quotes").select("*").eq("idempotency_key", input.idempotencyKey);
    existingQuery = input.ownerUserId ? existingQuery.eq("owner_user_id", input.ownerUserId) : existingQuery.eq("partner_id", input.partnerId);
    const { data: existingRows, error: existingError } = await existingQuery;
    if (existingError) throw new Error(`Liquidity idempotency lookup failed: ${existingError.message}`);
    if (existingRows?.length) {
      if (!existingRows.every((row: any) => quoteMatchesRequest(row, { inputAssetCode, outputAssetCode, amount, slippageBps, dealId: input.dealId, legIndex: dealContext?.legIndex ?? null, network }))) {
        throw new Error("Idempotency key was already used for a different liquidity quote request.");
      }
      for (const row of existingRows) {
        await recordFinancialEvent({
          eventType: "liquidity.quote_created", eventIdempotencyKey: `liquidity:quote:${row.id}`,
          rail: "crypto", network: `solana-${network}`, dealId: row.deal_id ?? null,
          actorUserId: input.ownerUserId ?? null, provider: String(row.provider),
          payload: { quoteId: row.id, provider: row.provider, inputAssetCode, outputAssetCode, amountInBaseUnits: amount, amountOutBaseUnits: row.amount_out_base_units, minimumOutBaseUnits: row.minimum_out_base_units, slippageBps },
        });
      }
      const quotes = sortQuotesByOutput(existingRows.map(normalizeSavedQuote));
      return { network, quotes, bestQuoteId: quotes[0]?.id ?? null, providerCount: quotes.length, idempotent: true, providerCoverage: "Quotes are returned only from providers that were successfully queried when this idempotency key was first used." };
    }
  }

  const providers = getLiquidityProviders(network);
  if (!providers.length) throw new Error(`No liquidity providers are enabled for Solana ${network}.`);
  const attempts = await Promise.allSettled(providers.map(async (provider) => {
    const quote = await provider.quote({ inputMint: inputAsset.mint, outputMint: outputAsset.mint, amountInBaseUnits: amount, slippageBps });
    validateProviderQuote(provider.id, quote, { inputMint: inputAsset.mint, outputMint: outputAsset.mint, amount, slippageBps });
    return { provider, quote };
  }));
  const successful = attempts.flatMap((attempt) => attempt.status === "fulfilled" ? [attempt.value] : []);
  if (!successful.length) {
    const reasons = attempts.flatMap((attempt) => attempt.status === "rejected" ? [attempt.reason instanceof Error ? attempt.reason.message : String(attempt.reason)] : []);
    throw new Error(`All configured liquidity providers failed to quote: ${reasons.join("; ")}`);
  }

  const expiresAt = new Date(Date.now() + 30_000).toISOString();
  const saved: any[] = [];
  for (const item of successful) {
    const quote: LiquidityProviderQuote = item.quote;
    const id = randomUUID();
    const { data, error } = await (admin as any).from("trustlayer_liquidity_quotes").insert({
      id, owner_user_id: input.ownerUserId ?? null, partner_id: input.partnerId ?? null,
      deal_id: input.dealId ?? null, leg_index: dealContext?.legIndex ?? null,
      network, provider: quote.provider, input_asset_code: inputAsset.code, input_mint: quote.inputMint,
      output_asset_code: outputAsset.code, output_mint: quote.outputMint,
      amount_in_base_units: quote.amountInBaseUnits, amount_out_base_units: quote.amountOutBaseUnits,
      minimum_out_base_units: quote.minimumOutBaseUnits, slippage_bps: quote.slippageBps,
      price_impact_pct: quote.priceImpactPct, route_payload: quote.routePayload,
      status: "quoted", idempotency_key: input.idempotencyKey ?? null, expires_at: expiresAt,
    }).select("id,provider,input_asset_code,input_mint,output_asset_code,output_mint,amount_in_base_units,amount_out_base_units,minimum_out_base_units,slippage_bps,price_impact_pct,status,expires_at,deal_id,leg_index").single();
    if (error || !data) throw new Error(`Liquidity quote from ${quote.provider} could not be saved: ${error?.message || "unknown error"}`);
    saved.push(normalizeSavedQuote(data));
    await recordFinancialEvent({
      eventType: "liquidity.quote_created", eventIdempotencyKey: `liquidity:quote:${id}`,
      rail: "crypto", network: `solana-${network}`, dealId: input.dealId ?? null,
      actorUserId: input.ownerUserId ?? null, provider: quote.provider,
      payload: { quoteId: id, provider: quote.provider, inputAssetCode, outputAssetCode, amountInBaseUnits: quote.amountInBaseUnits, amountOutBaseUnits: quote.amountOutBaseUnits, minimumOutBaseUnits: quote.minimumOutBaseUnits, slippageBps },
    });
  }
  const quotes = sortQuotesByOutput(saved);
  return {
    network, quotes, bestQuoteId: quotes[0]?.id ?? null,
    providerCount: quotes.length, attemptedProviderCount: providers.length,
    failedProviders: attempts.flatMap((attempt, index) => attempt.status === "rejected" ? [{ provider: providers[index].id, reason: attempt.reason instanceof Error ? attempt.reason.message : String(attempt.reason) }] : []),
    providerCoverage: providers.map((provider) => provider.id),
  };
}

export async function getOwnedLiquidityQuote(quoteId: string, ownerUserId: string) {
  const admin = createSupabaseAdminClient();
  const { data, error } = await (admin as any).from("trustlayer_liquidity_quotes").select("*").eq("id", quoteId).eq("owner_user_id", ownerUserId).maybeSingle();
  if (error || !data) throw new Error("Liquidity quote not found for this owner.");
  return data;
}
