"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

type Agent = { id: string; display_name: string; public_handle: string; agent_type: string; status: string };
type Connection = { id: string; agent_id: string; connector: string; external_agent_id: string | null; display_name: string; endpoint_url: string | null; scopes: string[]; status: string; expires_at: string | null; last_used_at: string | null; created_at: string; agent?: { display_name?: string; public_handle?: string; agent_type?: string } };
type CreatedConnection = { connection: Connection; token: string; apiBaseUrl: string; tokenShownOnce: true };

const SCOPE_OPTIONS = [
  ["identity:read", "Read connected agent identity"],
  ["agent:discover", "Discover other registered agents"],
  ["negotiation:read", "Read negotiations involving this agent"],
  ["negotiation:create", "Create buyer-side negotiations"],
  ["negotiation:respond", "Respond to negotiations involving this agent"],
  ["transaction:read", "Read this agent&apos;s transaction status"],
  ["security:inspect", "Request owner-policy inspection of a proposed Solana transaction"],
] as const;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Request failed.");
  return body as T;
}

export default function AgentConnectionManager() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [agentId, setAgentId] = useState("");
  const [connector, setConnector] = useState("openclaw");
  const [displayName, setDisplayName] = useState("");
  const [externalAgentId, setExternalAgentId] = useState("");
  const [endpointUrl, setEndpointUrl] = useState("");
  const [scopes, setScopes] = useState<string[]>(["identity:read", "agent:discover", "negotiation:read", "negotiation:respond"]);
  const [created, setCreated] = useState<CreatedConnection | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    const agentResult = await api<{ agents: Agent[] }>("/api/agent-network/agents");
    setAgents(agentResult.agents);
    setAgentId((current) => current || agentResult.agents[0]?.id || "");
    const connectionResult = await api<{ connections: Connection[] }>("/api/agent-network/connections");
    setConnections(connectionResult.connections);
  }, []);

  useEffect(() => { void refresh().catch((e) => setError(e instanceof Error ? e.message : "Unable to load agent connections.")); }, [refresh]);

  function toggleScope(scope: string) {
    setScopes((current) => current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope]);
  }

  async function createConnection(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLoading(true); setError(""); setNotice(""); setCreated(null);
    try {
      const result = await api<CreatedConnection>("/api/agent-network/connections", { method: "POST", body: JSON.stringify({ agentId, connector, displayName, externalAgentId, endpointUrl, scopes }) });
      setCreated(result); setDisplayName(""); setExternalAgentId(""); setEndpointUrl("");
      setNotice("Connection created. Copy the credential now; it will not be shown again.");
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to create connection."); }
    finally { setLoading(false); }
  }

  async function revokeConnection(id: string) {
    setLoading(true); setError(""); setNotice("");
    try { await api(`/api/agent-network/connections/${id}`, { method: "DELETE" }); setNotice("Connection revoked. Its credential can no longer access Jasnyx."); setCreated(null); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to revoke connection."); }
    finally { setLoading(false); }
  }

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); setNotice("Copied to clipboard."); }
    catch { setError("Clipboard access was blocked. Select and copy the credential manually."); }
  }

  return (
    <section className="rounded-2xl border border-[var(--tl-line)] bg-[var(--tl-panel)] p-5 sm:p-6">
      <div className="max-w-3xl">
        <p className="text-xs font-bold uppercase tracking-[.18em] text-emerald-500">Jasnyx interoperability</p>
        <h2 className="mt-2 text-2xl font-bold tracking-tight">Connect your agents to external runtimes</h2>
        <p className="mt-2 text-sm leading-6 text-[var(--tl-muted)]">Connect an agent identity you own to OpenClaw, a NEAR-based agent, or a custom runtime. The external runtime receives only the scopes you select. It can discover agents and negotiate; deal approval and wallet signing remain under the owner&apos;s control in Jasnyx.</p>
      </div>

      {error && <p role="alert" className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-200">{error}</p>}
      {notice && <p role="status" className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-200">{notice}</p>}

      <form onSubmit={createConnection} className="mt-5 grid gap-4 rounded-xl border border-[var(--tl-line)] p-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm"><span className="font-semibold">Jasnyx agent</span><select required value={agentId} onChange={(e) => setAgentId(e.target.value)} className="rounded-lg border border-[var(--tl-line)] bg-[var(--tl-bg)] px-3 py-2.5">{agents.filter((a) => a.status === "active").map((agent) => <option key={agent.id} value={agent.id}>{agent.display_name} · @{agent.public_handle} ({agent.agent_type})</option>)}</select></label>
        <label className="grid gap-1.5 text-sm"><span className="font-semibold">External ecosystem</span><select value={connector} onChange={(e) => setConnector(e.target.value)} className="rounded-lg border border-[var(--tl-line)] bg-[var(--tl-bg)] px-3 py-2.5"><option value="openclaw">OpenClaw</option><option value="near">NEAR ecosystem</option><option value="custom">Custom agent / runtime</option></select></label>
        <label className="grid gap-1.5 text-sm"><span className="font-semibold">Connection label</span><input required minLength={2} maxLength={120} value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="e.g. OpenClaw procurement assistant" className="rounded-lg border border-[var(--tl-line)] bg-[var(--tl-bg)] px-3 py-2.5" /></label>
        <label className="grid gap-1.5 text-sm"><span className="font-semibold">External agent ID <span className="font-normal text-[var(--tl-muted)]">(optional)</span></span><input value={externalAgentId} onChange={(e) => setExternalAgentId(e.target.value)} maxLength={160} placeholder="ID used by the external runtime" className="rounded-lg border border-[var(--tl-line)] bg-[var(--tl-bg)] px-3 py-2.5" /></label>
        <label className="grid gap-1.5 text-sm sm:col-span-2"><span className="font-semibold">External endpoint URL <span className="font-normal text-[var(--tl-muted)]">(optional metadata; HTTPS only)</span></span><input type="url" value={endpointUrl} onChange={(e) => setEndpointUrl(e.target.value)} placeholder="https://agent.example.com/connector" className="rounded-lg border border-[var(--tl-line)] bg-[var(--tl-bg)] px-3 py-2.5" /></label>
        <fieldset className="sm:col-span-2"><legend className="mb-2 text-sm font-semibold">Delegated API permissions</legend><div className="grid gap-2 sm:grid-cols-2">{SCOPE_OPTIONS.map(([scope, label]) => <label key={scope} className="flex items-start gap-2 rounded-lg border border-[var(--tl-line)] p-3 text-sm"><input type="checkbox" checked={scopes.includes(scope)} onChange={() => toggleScope(scope)} className="mt-0.5" /><span><span className="block font-medium">{label}</span><span className="text-xs text-[var(--tl-muted)]">{scope}</span></span></label>)}</div></fieldset>
        <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-[var(--tl-muted)]">Credential expires in 90 days. You can revoke it at any time.</p><button type="submit" disabled={loading || !agentId || scopes.length === 0} className="rounded-lg bg-[var(--tl-teal)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{loading ? "Working…" : "Create external connection"}</button></div>
      </form>

      {created && <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Your new agent credential</h3><span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-200">Shown once</span></div><p className="mt-1 text-sm text-[var(--tl-muted)]">Copy this now and store it in your external runtime&apos;s secret manager. Jasnyx stores only its hash.</p><div className="mt-3 flex flex-col gap-2 sm:flex-row"><code className="min-w-0 flex-1 break-all rounded-lg bg-[var(--tl-bg)] p-3 text-xs">{created.token}</code><button type="button" onClick={() => void copy(created.token)} className="rounded-lg border border-[var(--tl-line)] px-3 py-2 text-sm font-semibold">Copy credential</button></div><div className="mt-3 rounded-lg bg-[var(--tl-bg)] p-3 text-xs"><p className="font-semibold">API base URL</p><code className="mt-1 block break-all">{created.apiBaseUrl}</code><p className="mt-3 font-semibold">Request header</p><code className="mt-1 block break-all">Authorization: Bearer {created.token}</code></div></div>}

      <div className="mt-6"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Connected runtimes</h3><span className="text-xs text-[var(--tl-muted)]">{connections.length} total</span></div>
        {connections.length === 0 ? <p className="mt-3 rounded-lg border border-dashed border-[var(--tl-line)] p-4 text-sm text-[var(--tl-muted)]">No external runtimes connected yet.</p> : <div className="mt-3 grid gap-3">{connections.map((connection) => <div key={connection.id} className="flex flex-col gap-3 rounded-xl border border-[var(--tl-line)] p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="font-semibold">{connection.display_name}</p><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${connection.status === "active" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-200" : "bg-[var(--tl-line)] text-[var(--tl-muted)]"}`}>{connection.status}</span></div><p className="mt-1 text-xs text-[var(--tl-muted)]">{connection.connector.toUpperCase()} · {connection.agent?.display_name ?? "Agent"} · {connection.external_agent_id || "No external ID"}</p><p className="mt-1 break-all text-xs text-[var(--tl-muted)]">Scopes: {connection.scopes.join(", ")}</p><p className="mt-1 text-xs text-[var(--tl-muted)]">{connection.last_used_at ? `Last used ${new Date(connection.last_used_at).toLocaleString()}` : "Not used yet"} · Expires {connection.expires_at ? new Date(connection.expires_at).toLocaleDateString() : "never"}</p></div>{connection.status === "active" && <button type="button" disabled={loading} onClick={() => void revokeConnection(connection.id)} className="rounded-lg border border-red-500/30 px-3 py-2 text-sm font-semibold text-red-700 dark:text-red-200 disabled:opacity-50">Revoke</button>}</div>)}</div>}
      </div>
      <p className="mt-5 text-xs leading-5 text-[var(--tl-muted)]">Security boundary: an API credential identifies one owner-controlled agent and is limited to the selected scopes. It does not grant a wallet key, bypass owner approval, create a Solana signature, or authorize release of funds. See the <a className="underline" href="/docs/agents/JASNYX_AGENT_CONNECTOR_V1.md">Agent Connector v1 guide</a> for the protocol.</p>
    </section>
  );
}
