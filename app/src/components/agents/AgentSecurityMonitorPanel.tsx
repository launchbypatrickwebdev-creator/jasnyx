"use client";

import { useCallback, useEffect, useState } from "react";

type Monitor = { id: string; wallet_address: string; label?: string | null; status: string; last_scanned_at?: string | null };
type Incident = { id: string; title: string; severity: string; status: string; summary: string; opened_at?: string | null };
type SecurityEvent = { id: string; event_type: string; severity: string; summary: string; observed_at?: string | null; transaction_signature?: string | null };

export default function AgentSecurityMonitorPanel() {
  const [monitors, setMonitors] = useState<Monitor[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [wallet, setWallet] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const refresh = useCallback(async () => {
    const response = await fetch("/api/agent-network/security/monitor", { cache: "no-store" });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || "Unable to load security monitoring.");
    setMonitors(body.monitors || []); setIncidents(body.incidents || []); setEvents(body.events || []);
  }, []);
  useEffect(() => { refresh().catch((error) => setMessage(error instanceof Error ? error.message : "Unable to load monitoring.")); }, [refresh]);

  async function action(payload: Record<string, unknown>, endpoint = "/api/agent-network/security/monitor") {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(endpoint, { method: endpoint.includes("/incidents/") ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Security monitoring action failed.");
      await refresh(); setMessage("Security monitoring state updated.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Security monitoring action failed."); }
    finally { setBusy(false); }
  }

  async function addMonitor() {
    if (!wallet.trim()) return;
    await action({ action: "add", walletAddress: wallet.trim(), label: label.trim() || undefined });
    setWallet(""); setLabel("");
  }

  return (
    <section className="mt-4 rounded-xl border border-[var(--tl-line)] bg-white p-4">
      <h3 className="text-sm font-semibold">Wallet monitoring and security incidents</h3>
      <p className="mt-1 text-xs text-gray-600">Add wallets you want watched. Scans inspect recent Solana transactions and create incidents for failed transactions or observed outgoing transfers. Schedule the secured monitor cron endpoint for continuous scanning.</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_180px_auto]">
        <input value={wallet} onChange={(event) => setWallet(event.target.value)} placeholder="Solana wallet address" className="min-w-0 rounded-lg border p-2 text-xs" />
        <input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Label (optional)" className="rounded-lg border p-2 text-xs" />
        <button type="button" disabled={busy || !wallet.trim()} onClick={addMonitor} className="rounded-lg bg-black px-3 py-2 text-xs font-medium text-white disabled:opacity-50">Add wallet</button>
      </div>
      <div className="mt-4 space-y-2">
        {monitors.map((monitor) => (
          <div key={monitor.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
            <div className="min-w-0"><p className="text-xs font-semibold">{monitor.label || "Monitored wallet"}</p><p className="break-all font-mono text-[11px] text-gray-600">{monitor.wallet_address}</p><p className="text-[11px] text-gray-500">{monitor.status}{monitor.last_scanned_at ? ` · scanned ${new Date(monitor.last_scanned_at).toLocaleString()}` : " · not scanned yet"}</p></div>
            <div className="flex gap-2">
              <button type="button" disabled={busy || monitor.status !== "active"} onClick={() => action({ action: "scan", monitorId: monitor.id })} className="rounded border px-2 py-1 text-xs disabled:opacity-50">Scan now</button>
              {monitor.status === "active" && <button type="button" disabled={busy} onClick={() => action({ action: "pause", monitorId: monitor.id })} className="rounded border px-2 py-1 text-xs disabled:opacity-50">Pause</button>}
              {monitor.status === "paused" && <button type="button" disabled={busy} onClick={() => action({ action: "resume", monitorId: monitor.id })} className="rounded border px-2 py-1 text-xs disabled:opacity-50">Resume</button>}
              {monitor.status !== "revoked" && <button type="button" disabled={busy} onClick={() => action({ action: "revoke", monitorId: monitor.id })} className="rounded border px-2 py-1 text-xs disabled:opacity-50">Revoke</button>}
            </div>
          </div>
        ))}
        {!monitors.length && <p className="text-xs text-gray-500">No wallets are being monitored yet.</p>}
      </div>
      <div className="mt-5">
        <h4 className="text-xs font-semibold">Recent security events</h4>
        <div className="mt-2 space-y-2">
          {events.map((event) => <div key={event.id} className="rounded-lg border p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold">{event.event_type.replace(/_/g, " ")}</p><span className="rounded bg-gray-100 px-2 py-1 text-[10px]">{event.severity}</span></div><p className="mt-1 text-xs text-gray-600">{event.summary}</p><p className="mt-1 break-all font-mono text-[10px] text-gray-500">{event.transaction_signature}</p></div>)}
          {!events.length && <p className="text-xs text-gray-500">No security events recorded.</p>}
        </div>
      </div>
      <div className="mt-5">
        <h4 className="text-xs font-semibold">Recent incidents</h4>
        <div className="mt-2 space-y-2">
          {incidents.map((incident) => (
            <div key={incident.id} className="rounded-lg border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs font-semibold">{incident.title}</p><span className="rounded bg-gray-100 px-2 py-1 text-[10px]">{incident.severity} · {incident.status}</span></div>
              <p className="mt-1 text-xs text-gray-600">{incident.summary}</p>
              {!["resolved", "false_positive"].includes(incident.status) && <div className="mt-2 flex gap-2"><button type="button" disabled={busy} onClick={() => action({ status: "investigating" }, `/api/agent-network/security/incidents/${incident.id}`)} className="rounded border px-2 py-1 text-[11px]">Investigating</button><button type="button" disabled={busy} onClick={() => action({ status: "resolved" }, `/api/agent-network/security/incidents/${incident.id}`)} className="rounded border px-2 py-1 text-[11px]">Resolve</button><button type="button" disabled={busy} onClick={() => action({ status: "false_positive" }, `/api/agent-network/security/incidents/${incident.id}`)} className="rounded border px-2 py-1 text-[11px]">False positive</button></div>}
            </div>
          ))}
          {!incidents.length && <p className="text-xs text-gray-500">No security incidents recorded.</p>}
        </div>
      </div>
      {message && <p className="mt-3 text-xs text-gray-600">{message}</p>}
    </section>
  );
}
