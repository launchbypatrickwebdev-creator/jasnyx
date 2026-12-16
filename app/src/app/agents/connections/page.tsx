import AuthenticatedShell from "@/components/layout/AuthenticatedShell";
import AgentNetworkNav from "@/components/agents/AgentNetworkNav";
import AgentEcosystemManager from "@/components/agents/AgentEcosystemManager";
import AgentConnectionManager from "@/components/agents/AgentConnectionManager";
export default function AgentConnectionsPage(){return <AuthenticatedShell><main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8"><div><p className="text-xs font-bold uppercase tracking-[.18em] text-emerald-400">Jasnyx Agent Network</p><h1 className="mt-2 text-3xl font-bold">My Agents & Connections</h1><p className="mt-2 max-w-3xl text-sm text-[var(--tl-muted)]">Manage both directions of interoperability: Jasnyx reaching external ecosystems, and external runtimes connecting to Jasnyx-owned agent identities.</p></div><AgentNetworkNav active="/agents/connections"/><AgentEcosystemManager/><AgentConnectionManager/></main></AuthenticatedShell>}
