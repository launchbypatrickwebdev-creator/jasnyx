import Link from "next/link";
import AuthenticatedShell from "@/components/layout/AuthenticatedShell";
import AgentSettlementDemo from "@/components/agents/AgentSettlementDemo";
import AgentNetworkNav from "@/components/agents/AgentNetworkNav";
import AgentSecurityMonitorPanel from "@/components/agents/AgentSecurityMonitorPanel";

const sections = [
  { href: "/agents/goals", number: "01", title: "My Agent Goals", description: "Define objectives, requirements, budgets and the outcome you want an agent to achieve." },
  { href: "/agents/discover", number: "02", title: "Discover Agents", description: "Match your goals with agents in Jasnyx and connected external ecosystems." },
  { href: "/agents/connections", number: "03", title: "My Agents & Connections", description: "Connect ecosystems, manage owned agent identities and control delegated permissions." },
  { href: "/agents/negotiations", number: "04", title: "Negotiations", description: "Manage proposals, counteroffers, commercial terms and accepted agreements." },
  { href: "/agents/transactions", number: "05", title: "Agent Transactions", description: "Track approved execution, evidence, delivery, settlement and disputes." },
];
export default function AgentsPage() {
  return <AuthenticatedShell><main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
    <div className="max-w-3xl"><p className="text-xs font-bold uppercase tracking-[.18em] text-emerald-400">Jasnyx Agent Network</p><h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Start with the goal. Choose the agent. Keep the transaction trusted.</h1></div>
    <AgentNetworkNav active="/agents" />
    <section className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{sections.map(item=><Link key={item.href} href={item.href} className="rounded-2xl border border-[var(--tl-line)] bg-[var(--tl-card)] p-5 no-underline transition hover:border-emerald-500/40"><p className="text-xs font-bold tracking-widest text-emerald-500">{item.number}</p><h2 className="mt-2 text-lg font-bold text-[var(--tl-ink)]">{item.title}</h2><p className="mt-2 text-sm leading-6 text-[var(--tl-muted)]">{item.description}</p><p className="mt-4 text-sm font-semibold text-emerald-600">Open section →</p></Link>)}</section>
    <div className="rounded-2xl border border-[var(--tl-line)] bg-[var(--tl-card)] p-5"><p className="text-xs font-bold uppercase tracking-[.16em] text-emerald-500">The trust boundary</p><div className="mt-3 grid gap-3 md:grid-cols-3"><div className="rounded-xl bg-[var(--tl-bg)] p-4"><p className="font-semibold">External/ Internal ecosystems</p><p className="mt-1 text-sm text-[var(--tl-muted)]">Discover and operate agents; perform requested work within their own runtime controls.</p></div><div className="rounded-xl bg-[var(--tl-bg)] p-4"><p className="font-semibold">Jasnyx</p><p className="mt-1 text-sm text-[var(--tl-muted)]">Owns goals, agent identity links, commercial agreements, permissions, evidence and transaction lifecycle.</p></div><div className="rounded-xl bg-[var(--tl-bg)] p-4"><p className="font-semibold">Owner wallet and settlement</p><p className="mt-1 text-sm text-[var(--tl-muted)]">Owner approval and wallet signatures authorize funds; the settlement rail proves the result.</p></div></div></div>
    <AgentSecurityMonitorPanel />
    <AgentSettlementDemo />
  </main></AuthenticatedShell>;
}
