import { normalizeBaseUnits, normalizeSlippageBps } from "@/lib/liquidity/validation.mjs";
import type { LiquidityProviderAdapter } from "@/lib/liquidity/providers";

export type JupiterQuote = {
  inputMint: string;
  outputMint: string;
  inAmount: string;
  outAmount: string;
  otherAmountThreshold: string;
  swapMode: string;
  slippageBps: number;
  priceImpactPct?: string;
  routePlan?: unknown[];
  contextSlot?: number;
  timeTaken?: number;
  [key: string]: unknown;
};

function config() {
  const baseUrl = (process.env.JUPITER_API_BASE_URL || "https://api.jup.ag/swap/v1").replace(/\/$/, "");
  const apiKey = process.env.JUPITER_API_KEY?.trim() || "";
  if (!apiKey) throw new Error("Jupiter routing is not configured. Set the server-only JUPITER_API_KEY before enabling quote requests.");
  return { baseUrl, apiKey };
}

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const cfg = config();
  const headers = new Headers(init.headers);
  headers.set("x-api-key", cfg.apiKey);
  if (init.body) headers.set("Content-Type", "application/json");
  const response = await fetch(`${cfg.baseUrl}${path}`, {
    ...init,
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const raw = await response.text();
  let payload: unknown;
  try { payload = raw ? JSON.parse(raw) : {}; }
  catch { payload = { error: raw.slice(0, 300) }; }
  if (!response.ok) {
    const detail = payload && typeof payload === "object"
      ? String((payload as Record<string, unknown>).error || (payload as Record<string, unknown>).message || "")
      : "";
    throw new Error(`Jupiter API returned ${response.status}${detail ? `: ${detail.slice(0, 240)}` : "."}`);
  }
  return payload as T;
}

export async function getJupiterQuote(input: {
  inputMint: string;
  outputMint: string;
  amountInBaseUnits: string;
  slippageBps: number;
}): Promise<JupiterQuote> {
  const amount = normalizeBaseUnits(input.amountInBaseUnits, "Input amount");
  const slippageBps = normalizeSlippageBps(input.slippageBps);
  if (input.inputMint === input.outputMint) throw new Error("Input and output assets must be different.");
  const query = new URLSearchParams({
    inputMint: input.inputMint,
    outputMint: input.outputMint,
    amount,
    slippageBps: String(slippageBps),
    swapMode: "ExactIn",
  });
  const quote = await requestJson<JupiterQuote>(`/quote?${query.toString()}`);
  if (quote.inputMint !== input.inputMint || quote.outputMint !== input.outputMint) throw new Error("Jupiter quote asset pair does not match the requested pair.");
  if (normalizeBaseUnits(quote.inAmount, "Provider input amount") !== amount) throw new Error("Jupiter quote input amount does not match the request.");
  normalizeBaseUnits(quote.outAmount, "Provider output amount");
  normalizeBaseUnits(quote.otherAmountThreshold, "Provider minimum output");
  if (Number(quote.slippageBps) !== slippageBps) throw new Error("Jupiter quote slippage does not match the requested limit.");
  return quote;
}

export async function buildJupiterSwapTransaction(input: {
  quote: JupiterQuote;
  userPublicKey: string;
}) {
  const payload = await requestJson<{ swapTransaction?: string; lastValidBlockHeight?: number; prioritizationFeeLamports?: number }>("/swap", {
    method: "POST",
    body: JSON.stringify({
      quoteResponse: input.quote,
      userPublicKey: input.userPublicKey,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: "auto",
    }),
  });
  if (!payload.swapTransaction || !Number.isSafeInteger(payload.lastValidBlockHeight)) {
    throw new Error("Jupiter did not return a complete swap transaction and block-height expiry.");
  }
  return payload as { swapTransaction: string; lastValidBlockHeight: number; prioritizationFeeLamports?: number };
}


export const jupiterLiquidityProvider: LiquidityProviderAdapter = {
  id: "jupiter",
  networks: ["mainnet-beta"],
  async quote(input) {
    const quote = await getJupiterQuote(input);
    return {
      provider: "jupiter",
      inputMint: quote.inputMint,
      outputMint: quote.outputMint,
      amountInBaseUnits: quote.inAmount,
      amountOutBaseUnits: quote.outAmount,
      minimumOutBaseUnits: quote.otherAmountThreshold,
      slippageBps: quote.slippageBps,
      priceImpactPct: quote.priceImpactPct ?? null,
      routePayload: quote,
    };
  },
  async prepare(input) {
    return buildJupiterSwapTransaction({ quote: input.quote.routePayload as JupiterQuote, userPublicKey: input.userPublicKey });
  },
};
