"use client";

import { useEffect, useState } from "react";
import { PublicKey, SystemProgram, ComputeBudgetProgram } from "@solana/web3.js";
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { TRUSTLAYER_PROGRAM_ID } from "@/lib/crypto/solana";

type Policy = { allowed_program_ids?: string[]; denied_program_ids?: string[]; allowed_destination_wallets?: string[]; require_owner_approval?: boolean; monitor_wallets?: boolean };
const DEFAULT_PROGRAMS = [TRUSTLAYER_PROGRAM_ID.toBase58(), SystemProgram.programId.toBase58(), ComputeBudgetProgram.programId.toBase58(), TOKEN_PROGRAM_ID.toBase58(), ASSOCIATED_TOKEN_PROGRAM_ID.toBase58()];

export default function AgentSecurityPolicyEditor({ agentId }: { agentId: string }) {
  const [programs, setPrograms] = useState(DEFAULT_PROGRAMS.join("\n"));
  const [denied, setDenied] = useState("");
  const [destinations, setDestinations] = useState("");
  const [requireApproval, setRequireApproval] = useState(true);
  const [monitorWallets, setMonitorWallets] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    fetch(`/api/agent-network/security/policy?agentId=${encodeURIComponent(agentId)}`)
      .then(async (response) => { const body = await response.json(); if (!response.ok) throw new Error(body.error || "Unable to load policy."); return body.policy as Policy | null; })
      .then((policy) => {
        if (!active || !policy) return;
        setPrograms((policy.allowed_program_ids ?? []).join("\n"));
        setDenied((policy.denied_program_ids ?? []).join("\n"));
        setDestinations((policy.allowed_destination_wallets ?? []).join("\n"));
        setRequireApproval(policy.require_owner_approval !== false);
        setMonitorWallets(policy.monitor_wallets !== false);
      })
      .catch((error) => { if (active) setMessage(error instanceof Error ? error.message : "Unable to load policy."); });
    return () => { active = false; };
  }, [agentId]);

  async function save() {
    setBusy(true); setMessage("");
    try {
      const parse = (value: string) => [...new Set(value.split(/[\n,]+/).map((item) => item.trim()).filter(Boolean).map((item) => new PublicKey(item).toBase58()))];
      const response = await fetch("/api/agent-network/security/policy", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId, allowedProgramIds: parse(programs), deniedProgramIds: parse(denied), allowedDestinationWallets: parse(destinations), requireOwnerApproval: requireApproval, monitorWallets }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Unable to save security policy.");
      setMessage("Owner-controlled transaction firewall policy saved.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Unable to save security policy."); }
    finally { setBusy(false); }
  }

  return (
    <section className="mt-4 rounded-xl border border-[var(--tl-line)] bg-white p-4">
      <h3 className="text-sm font-semibold">Agent transaction firewall policy</h3>
      <p className="mt-1 text-xs text-gray-600">Only allow programs you trust. Deal-linked escrow/PDA, buyer and seller destinations are checked against the accepted deal; other transfer destinations must be added here.</p>
      <label className="mt-3 block text-xs font-medium">Allowed Solana program IDs</label>
      <textarea value={programs} onChange={(event) => setPrograms(event.target.value)} rows={4} className="mt-1 w-full rounded-lg border p-2 font-mono text-xs" />
      <label className="mt-3 block text-xs font-medium">Denied program IDs</label>
      <textarea value={denied} onChange={(event) => setDenied(event.target.value)} rows={2} className="mt-1 w-full rounded-lg border p-2 font-mono text-xs" placeholder="One public key per line" />
      <label className="mt-3 block text-xs font-medium">Additional allowed destination wallets</label>
      <textarea value={destinations} onChange={(event) => setDestinations(event.target.value)} rows={2} className="mt-1 w-full rounded-lg border p-2 font-mono text-xs" placeholder="One public key per line" />
      <div className="mt-3 flex flex-wrap gap-4 text-xs">
        <label className="flex items-center gap-2"><input type="checkbox" checked={requireApproval} onChange={(event) => setRequireApproval(event.target.checked)} /> Require owner approval</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={monitorWallets} onChange={(event) => setMonitorWallets(event.target.checked)} /> Wallet monitoring preference (registration and scan scheduling are separate)</label>
      </div>
      <button type="button" onClick={save} disabled={busy} className="mt-3 rounded-lg bg-black px-3 py-2 text-sm font-medium text-white disabled:opacity-50">{busy ? "Saving…" : "Save firewall policy"}</button>
      {message && <p className="mt-2 text-xs text-gray-700">{message}</p>}
    </section>
  );
}
