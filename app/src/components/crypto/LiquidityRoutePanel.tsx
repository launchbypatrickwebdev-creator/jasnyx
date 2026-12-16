"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { VersionedTransaction } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { getSolanaClientConnection } from "@/lib/network/client";
import { assertAgentTransactionFirewall } from "@/lib/agents/transaction-firewall-client";

type Asset = { code: string; assetType: string; decimals: number; tokenProgram?: string | null; registryVerified?: boolean };
type Quote = {
  id: string;
  provider: string;
  inputAssetCode: string;
  outputAssetCode: string;
  amountInBaseUnits: string;
  amountOutBaseUnits: string;
  minimumOutBaseUnits: string;
  slippageBps: number;
  priceImpactPct: string | null;
  expiresAt: string;
  status: string;
};

function toBaseUnits(value: string, decimals: number) {
  const normalized = value.trim();
  if (!/^\d+(\.\d+)?$/.test(normalized)) throw new Error("Enter a valid positive amount.");
  const [whole, fraction = ""] = normalized.split(".");
  if (fraction.length > decimals) throw new Error(`This asset supports at most ${decimals} decimal places.`);
  const base = BigInt(whole) * (10n ** BigInt(decimals)) + BigInt((fraction + "0".repeat(decimals)).slice(0, decimals) || "0");
  if (base <= 0n) throw new Error("Amount must be greater than zero.");
  return base.toString();
}

function fromBaseUnits(value: string, decimals: number) {
  const amount = BigInt(value);
  const scale = 10n ** BigInt(decimals);
  const whole = amount / scale;
  const fraction = (amount % scale).toString().padStart(decimals, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

/**
 * Solana same-chain liquidity helper (Jupiter).
 * Converts assets on Solana before the user funds escrow/Ax.
 * Does NOT fund escrow. Cross-chain bridging is a separate UI path.
 */
export default function LiquidityRoutePanel({
  dealId,
  outputAssetCode,
  legIndex = 0,
  agentTransactionId = null,
  agentId = null,
  targetAmountBaseUnits = null,
  partyLabel = null,
}: {
  dealId: string;
  outputAssetCode: string;
  legIndex?: 0 | 1;
  agentTransactionId?: string | null;
  agentId?: string | null;
  /** Optional leg amount in base units — used only for guidance copy. */
  targetAmountBaseUnits?: string | null;
  /** e.g. "buyer leg A" / "seller leg B" / "escrow" */
  partyLabel?: string | null;
}) {
  const { publicKey, connected, signTransaction } = useWallet();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [inputAssetCode, setInputAssetCode] = useState("");
  const [amount, setAmount] = useState("");
  const [slippageBps, setSlippageBps] = useState(50);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [executionId, setExecutionId] = useState<string | null>(null);
  const [preparedTransaction, setPreparedTransaction] = useState<string | null>(null);
  const [preparedLastValidBlockHeight, setPreparedLastValidBlockHeight] = useState<number | null>(null);
  const [signature, setSignature] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [verifyPending, setVerifyPending] = useState(false);

  const normalizedOutput = String(outputAssetCode || "").trim().toUpperCase();
  const legTitle = legIndex === 0 ? "leg A" : "leg B";
  const label = partyLabel || legTitle;

  const clearQuoteState = useCallback(() => {
    setQuote(null);
    setQuotes([]);
    setExecutionId(null);
    setPreparedTransaction(null);
    setPreparedLastValidBlockHeight(null);
    setSignature(null);
    setVerifyPending(false);
  }, []);

  const outputAsset = useMemo<Asset | undefined>(
    () => assets.find((asset: Asset) => asset.code.toUpperCase() === normalizedOutput),
    [assets, normalizedOutput],
  );

  const eligibleInputs = useMemo<Asset[]>(
    () =>
      assets.filter(
        (asset: Asset) =>
          asset.registryVerified &&
          asset.assetType !== "nft" &&
          asset.code.toUpperCase() !== normalizedOutput,
      ),
    [assets, normalizedOutput],
  );

  const targetHint = useMemo(() => {
    if (!targetAmountBaseUnits || !outputAsset) return null;
    try {
      return fromBaseUnits(String(targetAmountBaseUnits), outputAsset.decimals);
    } catch {
      return null;
    }
  }, [targetAmountBaseUnits, outputAsset]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/crypto/assets", { cache: "no-store" });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || "Unable to load assets.");
        const items = Array.isArray(body.assets) ? (body.assets as Asset[]) : [];
        if (cancelled) return;
        setAssets(items);
        const first = items.find(
          (asset) =>
            asset.registryVerified &&
            asset.assetType !== "nft" &&
            asset.code.toUpperCase() !== normalizedOutput,
        );
        if (first) setInputAssetCode(first.code);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Unable to load assets.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [normalizedOutput]);

  const inputAsset = useMemo(
    () => eligibleInputs.find((asset) => asset.code === inputAssetCode) || eligibleInputs[0],
    [eligibleInputs, inputAssetCode],
  );

  const requestQuote = useCallback(async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    clearQuoteState();
    try {
      if (!inputAsset || !outputAsset || !inputAsset.registryVerified || !outputAsset.registryVerified) {
        throw new Error("Both input and settlement assets must be explicitly enabled in crypto_assets for the selected network.");
      }
      const amountInBaseUnits = toBaseUnits(amount, inputAsset.decimals);
      const response = await fetch("/api/liquidity/quotes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dealId,
          legIndex,
          inputAssetCode: inputAsset.code,
          outputAssetCode: normalizedOutput,
          amountInBaseUnits,
          slippageBps,
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Quote request failed.");
      const list = Array.isArray(body.quotes) ? (body.quotes as Quote[]) : body.quote ? [body.quote as Quote] : [];
      if (!list.length) throw new Error("No liquidity quotes were returned.");
      setQuotes(list);
      setQuote(list[0]);
      setNotice("Quote ready. Review the minimum output, then prepare and sign the swap. Funding the deal remains a separate step.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Quote request failed.");
    } finally {
      setBusy(false);
    }
  }, [amount, clearQuoteState, dealId, inputAsset, legIndex, normalizedOutput, outputAsset, slippageBps]);

  const execute = useCallback(async () => {
    if (!quote || !publicKey || !signTransaction) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (!preparedTransaction) {
        const response = await fetch("/api/liquidity/prepare", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            quoteId: quote.id,
            walletAddress: publicKey.toBase58(),
            dealId,
            legIndex,
          }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.error || "Unable to prepare swap.");
        setExecutionId(String(body.executionId || body.id || ""));
        setPreparedTransaction(String(body.swapTransaction || ""));
        setPreparedLastValidBlockHeight(
          body.lastValidBlockHeight != null ? Number(body.lastValidBlockHeight) : null,
        );
        setNotice("Swap prepared. Sign in your wallet. This still does not fund escrow.");
        setBusy(false);
        return;
      }

      const raw = preparedTransaction;
      const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
      const tx = VersionedTransaction.deserialize(bytes);

      if (agentId && agentTransactionId) {
        await assertAgentTransactionFirewall(tx, {
          agentId,
          transactionId: agentTransactionId,
        });
      }

      const signed = await signTransaction(tx);
      const connection = getSolanaClientConnection();
      const sig = await connection.sendRawTransaction(signed.serialize(), {
        skipPreflight: false,
        preflightCommitment: "confirmed",
      });
      setSignature(sig);
      setVerifyPending(true);
      setNotice(`Swap submitted (${sig.slice(0, 8)}…). Verify finality next, then fund ${label} separately.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Swap execution failed.");
    } finally {
      setBusy(false);
    }
  }, [
    agentId,
    agentTransactionId,
    dealId,
    label,
    legIndex,
    preparedTransaction,
    publicKey,
    quote,
    signTransaction,
  ]);

  const verifyAgain = useCallback(async () => {
    if (!executionId || !signature) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/liquidity/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ executionId, signature }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "Verification failed.");
      if (body.status === "finalized") {
        setVerifyPending(false);
        setNotice(
          `Swap verified. You received ${outputAsset ? fromBaseUnits(String(body.amountOutBaseUnits || quote?.amountOutBaseUnits || "0"), outputAsset.decimals) : ""} ${normalizedOutput}. Next: fund ${label} with that asset — the swap did not fund escrow.`,
        );
      } else {
        setNotice(body.reason || "Still waiting for finality or reconciliation.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed.");
    } finally {
      setBusy(false);
    }
  }, [executionId, label, normalizedOutput, outputAsset, quote?.amountOutBaseUnits, signature]);

  // No settlement asset configured — do not render an empty converter.
  if (!normalizedOutput) return null;

  // Output asset is the only registered asset or not yet loaded with alternatives.
  if (assets.length > 0 && eligibleInputs.length === 0) {
    return (
      <section className="w-full rounded-xl border border-[var(--tl-line)] bg-[var(--tl-card)] p-4">
        <h3 className="font-semibold">Convert assets before funding {label}</h3>
        <p className="mt-1 text-sm text-[var(--tl-muted)]">
          No alternate registered input assets are available to swap into <strong>{normalizedOutput}</strong>. Use the
          fund action when you already hold {normalizedOutput}.
        </p>
      </section>
    );
  }

  return (
    <section className="w-full rounded-xl border border-[var(--tl-line)] bg-[var(--tl-card)] p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-semibold">Convert assets before funding {label}</h3>
        <span className="text-xs text-[var(--tl-muted)]">Solana liquidity routing</span>
      </div>
      <p className="mt-1 text-sm text-[var(--tl-muted)]">
        Swap output must match the agreed settlement asset: <strong>{normalizedOutput}</strong>. A verified swap does{" "}
        <strong>not</strong> fund escrow; funding remains a separate wallet action.
        {targetHint ? (
          <>
            {" "}
            This {label} needs about <strong>{targetHint} {normalizedOutput}</strong> (before fees).
          </>
        ) : null}
      </p>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1 text-sm">
          <span className="font-medium">Pay with</span>
          <select
            className="rounded-lg border border-[var(--tl-line)] bg-[var(--tl-bg)] px-3 py-2"
            value={inputAsset?.code || ""}
            onChange={(e) => {
              setInputAssetCode(e.target.value);
              clearQuoteState();
            }}
          >
            {eligibleInputs.map((asset) => (
              <option key={asset.code} value={asset.code}>
                {asset.code} · {asset.decimals} decimals
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1 text-sm">
          <span className="font-medium">Amount ({inputAsset?.code || "input"})</span>
          <input
            className="rounded-lg border border-[var(--tl-line)] bg-[var(--tl-bg)] px-3 py-2"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              clearQuoteState();
            }}
            placeholder="0.00"
            inputMode="decimal"
          />
        </div>
        <div className="grid gap-1 text-sm">
          <span className="font-medium">Maximum slippage</span>
          <select
            className="rounded-lg border border-[var(--tl-line)] bg-[var(--tl-bg)] px-3 py-2"
            value={slippageBps}
            onChange={(e) => {
              setSlippageBps(Number(e.target.value));
              clearQuoteState();
            }}
          >
            <option value={50}>0.50%</option>
            <option value={100}>1.00%</option>
            <option value={200}>2.00%</option>
            <option value={500}>5.00%</option>
          </select>
        </div>
        <div className="grid gap-1 text-sm">
          <span className="font-medium">Receive</span>
          <div className="rounded-lg border border-[var(--tl-line)] bg-[var(--tl-bg)] px-3 py-2">{normalizedOutput}</div>
        </div>
      </div>

      {quotes.length > 1 && (
        <div className="mt-3 grid gap-2">
          {quotes.map((option: Quote) => (
            <button
              key={option.id}
              type="button"
              onClick={() => {
                clearQuoteState();
                setQuote(option);
                setQuotes(quotes);
              }}
              className={`rounded-lg border p-3 text-left text-sm ${
                quote?.id === option.id ? "border-[var(--tl-teal)] bg-[var(--tl-teal)]/5" : "border-[var(--tl-line)]"
              }`}
            >
              <span className="flex items-center justify-between gap-3">
                <strong>{option.provider}</strong>
                <span>
                  {outputAsset ? fromBaseUnits(option.amountOutBaseUnits, outputAsset.decimals) : option.amountOutBaseUnits}{" "}
                  {normalizedOutput}
                </span>
              </span>
              <span className="mt-1 block text-xs text-[var(--tl-muted)]">
                Minimum {outputAsset ? fromBaseUnits(option.minimumOutBaseUnits, outputAsset.decimals) : option.minimumOutBaseUnits} · Impact{" "}
                {option.priceImpactPct ?? "not supplied"}
              </span>
            </button>
          ))}
        </div>
      )}

      {quote && (
        <div className="mt-3 rounded-lg border border-[var(--tl-line)] p-3 text-sm">
          <div className="flex justify-between gap-3">
            <span className="text-[var(--tl-muted)]">Quoted output</span>
            <strong>
              {outputAsset ? fromBaseUnits(quote.amountOutBaseUnits, outputAsset.decimals) : quote.amountOutBaseUnits}{" "}
              {normalizedOutput}
            </strong>
          </div>
          <div className="mt-1 flex justify-between gap-3">
            <span className="text-[var(--tl-muted)]">Minimum output</span>
            <strong>
              {outputAsset ? fromBaseUnits(quote.minimumOutBaseUnits, outputAsset.decimals) : quote.minimumOutBaseUnits}{" "}
              {normalizedOutput}
            </strong>
          </div>
          <div className="mt-1 flex justify-between gap-3">
            <span className="text-[var(--tl-muted)]">Provider / price impact</span>
            <span>
              {quote.provider} / {quote.priceImpactPct ?? "not supplied"}%
            </span>
          </div>
          <p className="mt-2 text-xs text-[var(--tl-muted)]">
            Suggested path: complete the swap → verify finality → use <strong>Fund {label}</strong> with {normalizedOutput}.
          </p>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void requestQuote()}
          disabled={busy || !amount || !inputAsset || !outputAsset}
          className="rounded-lg border border-[var(--tl-line)] px-4 py-2 text-sm font-semibold disabled:opacity-50"
        >
          {busy ? "Working…" : "Get best quote"}
        </button>
        {quote && (
          <button
            type="button"
            onClick={() => void execute()}
            disabled={busy || Boolean(signature) || !connected || !publicKey || !signTransaction}
            className="rounded-lg bg-[var(--tl-teal)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {preparedTransaction ? "Sign and submit swap" : "Prepare and sign swap"}
          </button>
        )}
        {executionId && signature && verifyPending && (
          <button
            type="button"
            onClick={() => void verifyAgain()}
            disabled={busy}
            className="rounded-lg border border-[var(--tl-line)] px-4 py-2 text-sm font-semibold disabled:opacity-50"
          >
            Verify finality
          </button>
        )}
      </div>

      {quote?.outputAssetCode === "SOL" && (
        <p className="mt-2 text-xs text-amber-700 dark:text-amber-200">
          Native SOL output requires additional rent/refund reconciliation and will not be auto-certified by the current
          verifier.
        </p>
      )}
      {!connected && <p className="mt-2 text-xs text-[var(--tl-muted)]">Connect the party wallet to prepare and sign a swap.</p>}
      {notice && <p className="mt-2 text-sm text-[var(--tl-teal)]">{notice}</p>}
      {error && <p className="mt-2 text-sm text-red-600 dark:text-red-300">{error}</p>}
    </section>
  );
}
