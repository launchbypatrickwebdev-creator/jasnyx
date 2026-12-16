"use client";

import { useState } from "react";

/**
 * Actions on an external goal match:
 * - Claim as my agent (you operate the external runtime)
 * - Invite operator (share link so another Jasnyx account claims)
 * Jasnyx-directory matches should not show this component.
 */
export default function ClaimExternalAgentActions({
  matchId,
  source,
  displayName,
  alreadyConnected,
}: {
  matchId: string;
  source: string;
  displayName: string;
  alreadyConnected?: boolean;
}) {
  const [busy, setBusy] = useState<"claim" | "invite" | null>(null);
  const [error, setError] = useState("");
  const [claimUrl, setClaimUrl] = useState("");
  const [message, setMessage] = useState("");

  if (String(source).toLowerCase() === "jasnyx") return null;

  async function claimSelf() {
    setBusy("claim");
    setError("");
    setMessage("");
    try {
      const res = await fetch(
        `/api/agent-network/matches/${encodeURIComponent(matchId)}/claim`,
        { method: "POST" }
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Claim failed");
      setMessage(
        body.reused
          ? "Already linked to your Jasnyx agent identity."
          : "Registered under your account. You can use this identity in formal negotiations."
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Claim failed");
    } finally {
      setBusy(null);
    }
  }

  async function inviteOperator() {
    setBusy("invite");
    setError("");
    setMessage("");
    setClaimUrl("");
    try {
      const res = await fetch(
        `/api/agent-network/matches/${encodeURIComponent(matchId)}/invite`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ expiresDays: 7 }),
        }
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Invite failed");
      setClaimUrl(body.claimUrl || "");
      setMessage(
        "Share this link with the external agent operator. They sign in and claim under their own Jasnyx account."
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invite failed");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-3 space-y-2 rounded-xl border border-[var(--tl-line)] bg-[rgba(6,17,39,0.35)] p-3">
      <p className="text-xs font-semibold text-[var(--tl-ink)]">
        Formal counterparty for {displayName}
      </p>
      <p className="text-xs leading-5 text-[var(--tl-muted)]">
        Task dispatch does not create a commercial party. Register a Jasnyx
        identity (you) or invite the external operator (them) before negotiation
        and deal bridge.
      </p>
      {alreadyConnected ? (
        <p className="text-xs font-medium text-[var(--tl-emerald)]">
          Identity linked · ready for formal negotiation when under a separate
          owner account.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!!busy}
            onClick={() => void claimSelf()}
            className="rounded-lg border border-[var(--tl-line)] px-3 py-2 text-xs font-semibold disabled:opacity-50"
          >
            {busy === "claim" ? "Claiming…" : "Claim as my agent"}
          </button>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => void inviteOperator()}
            className="rounded-lg bg-[var(--tl-teal)] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            {busy === "invite" ? "Creating link…" : "Invite operator to register"}
          </button>
        </div>
      )}
      {claimUrl ? (
        <p className="break-all rounded-lg border border-amber-500/30 bg-amber-500/5 p-2 font-mono text-[11px] text-amber-100">
          {claimUrl}
        </p>
      ) : null}
      {message ? (
        <p className="text-xs text-[var(--tl-emerald)]">{message}</p>
      ) : null}
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
    </div>
  );
}
