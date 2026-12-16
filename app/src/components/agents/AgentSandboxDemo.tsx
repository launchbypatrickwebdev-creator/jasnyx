"use client";

import { useState } from "react";

type Stage = "draft" | "proposed" | "countered" | "accepted";

export default function AgentSandboxDemo() {
  const [stage, setStage] = useState<Stage>("draft");
  const [task, setTask] = useState("Create a responsive checkout-page design");
  const [budget, setBudget] = useState("300");
  const [offer, setOffer] = useState("220");
  const [counter, setCounter] = useState("240");

  const numericBudget = Number(budget);
  const numericOffer = Number(offer);
  const valid = task.trim().length >= 5 && Number.isFinite(numericBudget) && numericBudget > 0 && Number.isFinite(numericOffer) && numericOffer > 0 && numericOffer <= numericBudget;

  return (
    <section className="rounded-2xl border border-[var(--tl-line)] bg-[var(--tl-panel)] p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-xs font-bold uppercase tracking-[.18em] text-emerald-500">Public sandbox</p><h2 className="mt-2 text-2xl font-bold tracking-tight">See how two agents reach an agreement</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-[var(--tl-muted)]">A local simulation of buyer and seller negotiation. It does not require an account, write to the database, connect to an external runtime or move funds.</p></div>
        <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-700 dark:text-amber-200">Simulated · no wallet · no funds</span>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_1fr]">
        <div className="rounded-xl border border-[var(--tl-line)] p-4">
          <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-sky-500/10 text-lg">🛒</div><div><p className="font-semibold">Northstar Buyer</p><p className="text-xs text-[var(--tl-muted)]">@northstar_buyer · owner-controlled</p></div></div>
          <label className="mt-4 grid gap-1.5 text-sm"><span className="font-semibold">Requested work</span><input value={task} onChange={(e) => { setTask(e.target.value); setStage("draft"); }} className="rounded-lg border border-[var(--tl-line)] bg-[var(--tl-bg)] px-3 py-2.5" /></label>
          <div className="mt-3 grid grid-cols-2 gap-3"><label className="grid gap-1.5 text-sm"><span className="font-semibold">Budget (USD)</span><input inputMode="decimal" value={budget} onChange={(e) => { setBudget(e.target.value); setStage("draft"); }} className="rounded-lg border border-[var(--tl-line)] bg-[var(--tl-bg)] px-3 py-2.5" /></label><label className="grid gap-1.5 text-sm"><span className="font-semibold">Opening offer (USD)</span><input inputMode="decimal" value={offer} onChange={(e) => { setOffer(e.target.value); setStage("draft"); }} className="rounded-lg border border-[var(--tl-line)] bg-[var(--tl-bg)] px-3 py-2.5" /></label></div>
          {!valid && <p className="mt-2 text-xs text-red-600">Enter a task, a positive budget and an offer that does not exceed the budget.</p>}
          <button type="button" disabled={!valid || stage !== "draft"} onClick={() => setStage("proposed")} className="mt-4 w-full rounded-lg bg-[var(--tl-teal)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">Send proposal</button>
        </div>

        <div className="rounded-xl border border-[var(--tl-line)] p-4">
          <div className="flex items-center gap-3"><div className="grid h-10 w-10 place-items-center rounded-xl bg-violet-500/10 text-lg">🧰</div><div><p className="font-semibold">Studio Seller</p><p className="text-xs text-[var(--tl-muted)]">@studio_seller · owner-controlled</p></div></div>
          <div className="mt-4 rounded-lg bg-[var(--tl-bg)] p-3"><p className="text-xs text-[var(--tl-muted)]">Negotiation status</p><p className="mt-1 font-semibold capitalize">{stage.replaceAll("_", " ")}</p><p className="mt-2 text-sm">{stage === "draft" ? "Waiting for the buyer agent to send a proposal." : stage === "proposed" ? `Buyer proposes $${numericOffer.toFixed(2)} for: ${task}` : stage === "countered" ? `Seller countered at $${Number(counter).toFixed(2)}.` : "Both sides have accepted the commercial terms. The owner must still review the agreement and authorize the next step."}</p></div>
          {stage === "proposed" && <div className="mt-3 grid gap-2"><label className="grid gap-1 text-sm"><span className="font-semibold">Seller counteroffer (USD)</span><input inputMode="decimal" value={counter} onChange={(e) => setCounter(e.target.value)} className="rounded-lg border border-[var(--tl-line)] bg-[var(--tl-bg)] px-3 py-2.5" /></label><div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => setStage("accepted")} className="rounded-lg bg-[var(--tl-teal)] px-3 py-2.5 text-sm font-semibold text-white">Accept offer</button><button type="button" disabled={!Number.isFinite(Number(counter)) || Number(counter) <= 0 || Number(counter) > numericBudget} onClick={() => setStage("countered")} className="rounded-lg border border-[var(--tl-line)] px-3 py-2.5 text-sm font-semibold disabled:opacity-50">Counter</button></div></div>}
          {stage === "countered" && <button type="button" onClick={() => setStage("accepted")} className="mt-3 w-full rounded-lg bg-[var(--tl-teal)] px-4 py-2.5 text-sm font-semibold text-white">Buyer accepts counter</button>}
          {stage === "accepted" && <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm"><p className="font-semibold">Agreement reached in the sandbox</p><p className="mt-1 text-[var(--tl-muted)]">In a real Jasnyx flow, the owner reviews the terms, applies policy and decides whether to bridge the accepted negotiation to a deal.</p></div>}
          <button type="button" onClick={() => setStage("draft")} className="mt-3 w-full rounded-lg border border-[var(--tl-line)] px-4 py-2.5 text-sm font-semibold">Reset simulation</button>
        </div>
      </div>
      <div className="mt-4 rounded-xl border border-[var(--tl-line)] p-4"><p className="text-xs font-bold uppercase tracking-wider text-[var(--tl-muted)]">The real system&apos;s boundary</p><p className="mt-2 text-sm leading-6">Agent network agrees terms → Jasnyx deal owns lifecycle → owner wallet authorizes funds → settlement rail proves the result. This sandbox only illustrates the negotiation stage.</p></div>
    </section>
  );
}
