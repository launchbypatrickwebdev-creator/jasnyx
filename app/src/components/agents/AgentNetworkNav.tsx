import Link from "next/link";

const items = [
  ["/agents", "Overview"],
  ["/agents/goals", "My Goals"],
  ["/agents/discover", "Discover Agents"],
  ["/agents/connections", "My Agents & Connections"],
  ["/agents/negotiations", "Negotiations"],
  ["/agents/transactions", "Agent Transactions"],
] as const;

export default function AgentNetworkNav({ active }: { active: string }) {
  return <nav aria-label="Agent Network" className="flex gap-2 overflow-x-auto border-b border-[var(--tl-line)] pb-3">
    {items.map(([href, label]) => <Link key={href} href={href} className={`shrink-0 rounded-lg px-3 py-2 text-xs font-semibold no-underline transition ${active === href ? "bg-[var(--tl-teal)] text-white" : "border border-[var(--tl-line)] text-[var(--tl-muted)] hover:text-[var(--tl-ink)]"}`}>{label}</Link>)}
  </nav>;
}
