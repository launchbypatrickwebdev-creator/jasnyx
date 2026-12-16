import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeBaseUnits,
  normalizeSlippageBps,
  assertQuoteBounds,
  sortQuotesByOutput,
} from "../../src/lib/liquidity/validation.mjs";

test("base-unit amounts are positive integer strings", () => {
  assert.equal(normalizeBaseUnits("00042"), "00042");
  for (const value of ["", "0", "-1", "1.2", "1e6", "abc"]) {
    assert.throws(() => normalizeBaseUnits(value));
  }
});

test("slippage is bounded to 1..1000 bps", () => {
  assert.equal(normalizeSlippageBps(50), 50);
  for (const value of [0, -1, 1001, 1.5, "bad"]) {
    assert.throws(() => normalizeSlippageBps(value));
  }
});

test("quote bounds reject expired quotes and minimums above expected output", () => {
  const now = Date.now();
  assert.equal(assertQuoteBounds({ amountInBaseUnits: "100", amountOutBaseUnits: "90", minimumOutBaseUnits: "80", expiresAt: new Date(now + 20_000).toISOString() }, now).minimumOut, 80n);
  assert.throws(() => assertQuoteBounds({ amountInBaseUnits: "100", amountOutBaseUnits: "90", minimumOutBaseUnits: "91", expiresAt: new Date(now + 20_000).toISOString() }, now));
  assert.throws(() => assertQuoteBounds({ amountInBaseUnits: "100", amountOutBaseUnits: "90", minimumOutBaseUnits: "80", expiresAt: new Date(now - 1).toISOString() }, now));
});

test("route comparison uses integer output amounts, not floating point", () => {
  const sorted = sortQuotesByOutput([
    { id: "a", amountOutBaseUnits: "9007199254740992", priceImpactPct: "0.01" },
    { id: "b", amountOutBaseUnits: "9007199254740993", priceImpactPct: "0.02" },
  ]);
  assert.deepEqual(sorted.map((quote) => quote.id), ["b", "a"]);
});
