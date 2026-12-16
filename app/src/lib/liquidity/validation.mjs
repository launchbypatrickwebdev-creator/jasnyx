export const MAX_SLIPPAGE_BPS = 1000;
export const MIN_QUOTE_LIFETIME_MS = 5_000;
export const MAX_QUOTE_LIFETIME_MS = 60_000;

export function normalizeBaseUnits(value, field = "amount") {
  const normalized = String(value ?? "").trim();
  if (!/^\d+$/.test(normalized) || BigInt(normalized) <= 0n) {
    throw new Error(`${field} must be a positive integer base-unit amount.`);
  }
  return normalized;
}

export function normalizeSlippageBps(value) {
  const slippage = Number(value);
  if (!Number.isInteger(slippage) || slippage < 1 || slippage > MAX_SLIPPAGE_BPS) {
    throw new Error(`Slippage must be an integer between 1 and ${MAX_SLIPPAGE_BPS} basis points.`);
  }
  return slippage;
}

export function assertQuoteBounds(quote, now = Date.now()) {
  if (!quote || !Number.isFinite(Date.parse(quote.expiresAt))) {
    throw new Error("Liquidity quote has no valid expiry.");
  }
  const expiry = Date.parse(quote.expiresAt);
  if (expiry <= now) throw new Error("Liquidity quote has expired. Request a fresh quote.");
  if (expiry - now > MAX_QUOTE_LIFETIME_MS + 2_000) {
    throw new Error("Liquidity quote expiry exceeds the permitted window.");
  }
  const amountIn = BigInt(normalizeBaseUnits(quote.amountInBaseUnits, "Input amount"));
  const amountOut = BigInt(normalizeBaseUnits(quote.amountOutBaseUnits, "Quoted output"));
  const minimumOut = BigInt(normalizeBaseUnits(quote.minimumOutBaseUnits, "Minimum output"));
  if (minimumOut > amountOut) throw new Error("Minimum output cannot exceed quoted output.");
  if (amountIn <= 0n) throw new Error("Input amount must be positive.");
  return { amountIn, amountOut, minimumOut, expiry };
}

export function sortQuotesByOutput(quotes) {
  return [...quotes].sort((a, b) => {
    const left = BigInt(a.amountOutBaseUnits);
    const right = BigInt(b.amountOutBaseUnits);
    return left === right ? Number(a.priceImpactPct || 0) - Number(b.priceImpactPct || 0) : left > right ? -1 : 1;
  });
}
