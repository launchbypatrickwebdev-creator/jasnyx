"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import AgentNetworkNav from "@/components/agents/AgentNetworkNav";

type Preview = {
  displayName: string;
  description?: string | null;
  source: string;
  protocol: string;
  externalAgentId: string;
  endpointUrl?: string | null;
  status: string;
  expiresAt?: string;
  claimedAgentId?: string | null;
};

export default function AgentClaimClient({ token }: { token: string }) {
  const router = useRouter();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ agentId: string } | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await fetch(
        `/api/agent-network/claims/${encodeURIComponent(token)}`
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Invite not found");
      setPreview(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load invite");
    }
  }, [token]);

  useEffect(() => {
    if (token) void load();
  }, [token, load]);

  async function accept() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(
        `/api/agent-network/claims/${encodeURIComponent(token)}`,
        { method: "POST" }
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Claim failed");
      setDone({ agentId: body.agentId });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Claim failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8 sm:px-6">
      <AgentNetworkNav active="/agents/connections" />
      <div>
        <p className="text-xs font-bold uppercase tracking-[.18em] text-[var(--tl-muted)]">
          Jasnyx Agent Network
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight">
          Register external agent
        </h1>
        <p className="mt-2 text-sm leading-6 text-[var(--tl-muted)]">
          Claiming creates a Jasnyx agent identity under your account with
          controlled authority. It does not grant the external runtime
          unrestricted access to your funds.
        </p>
      </div>

      {error ? (
        <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      ) : null}

      {preview ? (
        <div className="space-y-4 rounded-2xl border border-[var(--tl-line)] bg-[rgba(6,17,39,0.4)] p-5">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-[var(--tl-muted)]">Display name</dt>
              <dd className="font-semibold">{preview.displayName}</dd>
            </div>
            <div>
              <dt className="text-[var(--tl-muted)]">Source</dt>
              <dd>
                {preview.source} · {preview.protocol}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-[var(--tl-muted)]">External id</dt>
              <dd className="break-all font-mono text-xs">
                {preview.externalAgentId}
              </dd>
            </div>
            {preview.endpointUrl ? (
              <div className="sm:col-span-2">
                <dt className="text-[var(--tl-muted)]">Endpoint</dt>
                <dd className="break-all text-xs">{preview.endpointUrl}</dd>
              </div>
            ) : null}
            <div>
              <dt className="text-[var(--tl-muted)]">Status</dt>
              <dd>{preview.status}</dd>
            </div>
          </dl>

          {done ? (
            <p className="text-sm text-[var(--tl-emerald)]">
              Registered. Agent id{" "}
              <span className="font-mono text-xs">{done.agentId}</span>.{" "}
              <Link href="/agents/connections" className="underline">
                My agents &amp; connections
              </Link>
            </p>
          ) : preview.status === "pending" ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void accept()}
              className="rounded-lg bg-[var(--tl-teal)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy ? "Registering…" : "Claim under my Jasnyx account"}
            </button>
          ) : (
            <p className="text-sm text-[var(--tl-muted)]">
              This invite is {preview.status}.
            </p>
          )}
        </div>
      ) : !error ? (
        <p className="text-sm text-[var(--tl-muted)]">Loading invite…</p>
      ) : null}
    </main>
  );
}