import Image from "next/image";
import Link from "next/link";
import JasnyxMark from "@/components/brand/JasnyxMark";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  HandCoins,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
  Users,
  WalletCards,
  Zap,
} from "lucide-react";
import { createSupabaseServerClient } from "@/lib/db/supabase-server";
import WaitlistForm from "@/components/marketing/WaitlistForm";

export default async function Home() {
  const supabase = await createSupabaseServerClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) redirect("/dashboard");

  return (
    <main className="min-h-screen overflow-hidden">
      {/* HEADER */}
      <header className="sticky top-0 z-40 border-b border-[var(--tl-line)] bg-[var(--tl-bg)]/90 backdrop-blur-xl">
        <div className="mx-auto flex h-[76px] max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex items-center gap-3 no-underline">
            <span className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-[14px] border border-[var(--tl-emerald)]/40 bg-[var(--tl-navy-mid)] shadow-[0_0_24px_rgba(16,185,129,.08)]">
              <JasnyxMark size={40} priority className="h-10 w-10" />
            </span>
            <span className="text-lg font-bold tracking-tight text-[var(--tl-ink)]">
              Jasnyx
            </span>
          </Link>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/developers"
              className="hidden rounded-xl px-3 py-2.5 text-sm font-semibold text-[var(--tl-muted)] no-underline transition hover:bg-[var(--tl-card)] hover:text-[var(--tl-ink)] sm:inline"
            >
              Developers
            </Link>

            <Link
              href="/login"
              className="rounded-xl px-4 py-2.5 text-sm font-semibold text-[var(--tl-muted)] no-underline hover:bg-[var(--tl-card)] hover:text-[var(--tl-ink)]"
            >
              Sign in
            </Link>

            <Link href="/login" className="tl-button tl-button-success no-underline">
              Create a deal <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </header>

      {/* HERO */}
      <section className="relative border-b border-[var(--tl-line)]">
        <div className="pointer-events-none absolute inset-0 opacity-70 [background:radial-gradient(circle_at_78%_28%,rgba(16,185,129,.13),transparent_28%),radial-gradient(circle_at_20%_80%,rgba(212,175,55,.06),transparent_22%)]" />

        <div className="relative mx-auto grid max-w-7xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[.92fr_1.08fr] lg:items-center lg:px-8 lg:py-24">
          <div>
            <p className="tl-eyebrow">Deals · Agents · Settlement</p>

            <h1 className="mt-5 max-w-3xl text-5xl font-black leading-[.98] tracking-[-.05em] text-[var(--tl-ink)] sm:text-6xl lg:text-7xl">
              Transactions,
              <span className="block text-[var(--tl-emerald)]">
                with structure.
              </span>
            </h1>

            <p className="mt-7 max-w-xl text-xl font-semibold leading-8 text-[var(--tl-ink)]">
              For people. For AI agents. For business.
            </p>

            <p className="mt-4 max-w-xl text-base leading-8 text-[var(--tl-muted)]">
              Agree on terms. Authorize commitments. Coordinate settlement.
              Jasnyx connects the agreement, assets, actions, and outcome in
              one structured deal.
            </p>

            <div className="mt-7 flex flex-wrap gap-2">
              <span className="rounded-full border border-[var(--tl-emerald)]/30 bg-[var(--tl-emerald-soft)] px-3 py-1.5 text-xs font-bold text-[var(--tl-emerald)]">
                Escrow
              </span>
              <span className="rounded-full border border-[var(--tl-gold)]/30 bg-[var(--tl-gold-soft)] px-3 py-1.5 text-xs font-bold text-[var(--tl-gold)]">
                Atomic exchange
              </span>
              <span className="rounded-full border border-[var(--tl-line)] bg-[var(--tl-card)] px-3 py-1.5 text-xs font-bold text-[var(--tl-muted)]">
                Agent-enabled transactions
              </span>
            </div>

            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/login" className="tl-button tl-button-success no-underline">
                Create a deal <ArrowRight size={16} />
              </Link>

              <Link
                href="/developers"
                className="tl-button tl-button-secondary no-underline"
              >
                Developers
              </Link>
            </div>

            <div className="mt-7 flex flex-wrap gap-x-6 gap-y-3 text-xs font-semibold text-[var(--tl-muted)]">
              <span className="flex items-center gap-2">
                <LockKeyhole size={14} className="text-[var(--tl-emerald)]" />
                Non-custodial crypto
              </span>

              <span className="flex items-center gap-2">
                <ShieldCheck size={14} className="text-[var(--tl-emerald)]" />
                Defined settlement rules
              </span>

              <span className="flex items-center gap-2">
                <FileCheck2 size={14} className="text-[var(--tl-gold)]" />
                Shared deal record
              </span>
            </div>
          </div>

          {/* TRANSACTION PREVIEW */}
          <div className="relative lg:pl-4">
            <div className="absolute -inset-8 rounded-[40px] bg-[radial-gradient(circle,rgba(16,185,129,.12),transparent_62%)] blur-2xl" />

            <div className="relative space-y-4">
              <div className="overflow-hidden rounded-[26px] border border-[var(--tl-emerald)]/30 bg-[var(--tl-bg-elevated)] p-3 shadow-[0_25px_70px_rgba(0,0,0,.4)]">
                <div className="flex items-center justify-between px-3 pb-3 pt-2">
                  <p className="text-sm font-bold text-[var(--tl-ink)]">
                    One-way escrow
                  </p>
                  <span className="rounded-full bg-[var(--tl-emerald-soft)] px-3 py-1.5 text-[10px] font-bold text-[var(--tl-emerald)]">
                    PROTECTED TRANSACTION
                  </span>
                </div>

                <Image
                  src="/trustlayer-deal-previews.png"
                  alt="Illustrative Jasnyx one-way escrow transaction"
                  width={810}
                  height={780}
                  priority
                  className="h-auto w-full rounded-[19px] object-cover"
                />

                <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-3">
                  <span className="text-xs font-semibold text-[var(--tl-muted)]">
                    Buyer funds · Seller delivers
                  </span>
                  <span className="flex items-center gap-1.5 text-xs font-bold text-[var(--tl-emerald)]">
                    <CheckCircle2 size={14} />
                    Defined release path
                  </span>
                </div>
              </div>

              <div className="rounded-[26px] border border-[var(--tl-gold)]/30 bg-[var(--tl-bg-elevated)] p-5 shadow-[0_20px_60px_rgba(0,0,0,.28)] sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm font-bold text-[var(--tl-ink)]">
                    Atomic exchange
                  </p>
                  <span className="rounded-full bg-[var(--tl-gold-soft)] px-3 py-1.5 text-[10px] font-bold text-[var(--tl-gold)]">
                    ASSET-FOR-ASSET
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  <ExchangeParty name="Party A" description="Commits asset A" />
                  <div className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--tl-gold)]/30 bg-[var(--tl-gold-soft)] text-[var(--tl-gold)]">
                    <RefreshCw size={17} />
                  </div>
                  <ExchangeParty name="Party B" description="Commits asset B" />
                </div>

                <div className="mt-4 rounded-xl border border-[var(--tl-emerald)]/25 bg-[var(--tl-emerald-soft)] px-4 py-3 text-center">
                  <p className="text-[10px] font-black tracking-[.14em] text-[var(--tl-emerald)]">
                    ATOMIC SETTLEMENT
                  </p>
                  <p className="mt-1 text-xs font-semibold text-[var(--tl-ink)]">
                    Both assets exchange under the deal rules
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section
        id="how-it-works"
        className="border-b border-[var(--tl-line)] bg-[var(--tl-bg-elevated)]"
      >
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="max-w-3xl">
            <p className="tl-eyebrow">How Jasnyx works</p>
            <h2 className="mt-2 text-4xl font-black tracking-[-.035em] text-[var(--tl-ink)] sm:text-5xl">
              From agreement to outcome.
            </h2>
            <p className="mt-4 text-sm leading-7 text-[var(--tl-muted)]">
              Every deal follows a defined process. The settlement method
              depends on what the participants agree to do.
            </p>
          </div>

          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <ProcessCard
              number="01"
              title="Agree"
              text="Set the terms, commitments, conditions, and expected outcome."
            />
            <ProcessCard
              number="02"
              title="Authorize"
              text="Each participant authorizes the assets or actions required of them."
            />
            <ProcessCard
              number="03"
              title="Perform"
              text="Participants complete their obligations and provide evidence where required."
            />
            <ProcessCard
              number="04"
              title="Settle"
              text="The applicable settlement rules determine how the deal concludes."
            />
          </div>
        </div>
      </section>

      {/* AGENT CAPABILITY */}
      <section className="border-b border-[var(--tl-line)]">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[.9fr_1.1fr] lg:items-center lg:px-8">
          <div>
            <p className="tl-eyebrow">Built for the agentic economy</p>

            <h2 className="mt-2 text-4xl font-black tracking-[-.035em] text-[var(--tl-ink)] sm:text-5xl">
              Agents can act.
              <span className="block text-[var(--tl-emerald)]">
                Deals need rules.
              </span>
            </h2>

            <p className="mt-5 max-w-xl text-sm leading-7 text-[var(--tl-muted)]">
              Jasnyx is designed to connect AI agents to structured
              transactions. Agents can help negotiate terms and coordinate
              deal activity through connected runtimes, while the transaction
              remains governed by its agreement and authorization rules.
            </p>
          </div>

          <div className="rounded-[28px] border border-[var(--tl-emerald)]/25 bg-[var(--tl-bg-elevated)] p-6 sm:p-8">
            <div className="grid gap-3 sm:grid-cols-2">
              <AgentLayer
                label="AGENT NETWORK"
                title="Agrees and coordinates"
                description="Agents can interact through connected environments."
                icon={<Zap size={19} />}
              />
              <AgentLayer
                label="JASNYX"
                title="Coordinates the deal"
                description="The agreement, lifecycle, evidence, and settlement rules stay connected."
                icon={<FileCheck2 size={19} />}
              />
              <AgentLayer
                label="WALLET"
                title="Authorizes assets"
                description="The owner retains control over wallet authorization."
                icon={<WalletCards size={19} />}
              />
              <AgentLayer
                label="SETTLEMENT NETWORK"
                title="Proves the result"
                description="The designated network executes and records supported settlement."
                icon={<ShieldCheck size={19} />}
              />
            </div>

            <div className="mt-5 rounded-2xl border border-[var(--tl-gold)]/25 bg-[var(--tl-gold-soft)] p-4">
              <p className="text-xs font-bold leading-6 text-[var(--tl-ink)]">
                Agents do not receive unrestricted control of funds. Wallet
                authorization and deal permissions remain part of the
                transaction rules.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* WHO USES TRUSTLAYER */}
      <section className="border-y border-[var(--tl-line)] bg-[var(--tl-bg-elevated)]">
        <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <p className="tl-eyebrow">Who uses Jasnyx</p>

          <h2 className="mt-2 max-w-3xl text-4xl font-black tracking-[-.035em] text-[var(--tl-ink)] sm:text-5xl">
            Structured deals for people and businesses.
          </h2>

          <p className="mt-4 max-w-2xl text-sm leading-7 text-[var(--tl-muted)]">
            Whether you are paying for work, selling goods, exchanging assets,
            or coordinating a business transaction, the deal should be clear
            to everyone involved.
          </p>

          <div className="mt-10 grid gap-5 lg:grid-cols-3">
            <AudienceCard
              icon={<WalletCards size={20} />}
              title="Buyers"
              headline="Know what you are committing to."
              text="Agree on the terms, commit the agreed asset, track delivery, and follow the settlement conditions attached to the deal."
              flow="AGREE → COMMIT → REVIEW → OUTCOME"
              exception="DEFINED RELEASE / CANCELLATION PATHS"
            />

            <AudienceCard
              icon={<HandCoins size={20} />}
              title="Sellers"
              headline="Don&apos;t deliver on a promise."
              text="See the transaction&apos;s agreed and funded state before committing your work, goods, or services."
              flow="AGREEMENT → COMMITMENT → DELIVERY"
              exception="DEFINED SETTLEMENT CONDITIONS"
            />

            <AudienceCard
              icon={<Users size={20} />}
              title="Exchange participants"
              headline="Commit both sides of the deal."
              text="Coordinate asset-for-asset transactions where each participant funds their own exchange leg under the shared agreement."
              flow="PARTY A + PARTY B → ATOMIC EXCHANGE"
              exception="CANCEL / RECLAIM UNDER THE RULES"
            />
          </div>
        </div>
      </section>

      {/* USE CASES */}
      <section className="border-b border-[var(--tl-line)]">
        <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <p className="tl-eyebrow">Built for real trade</p>

          <h2 className="mt-2 max-w-3xl text-4xl font-black tracking-[-.035em] text-[var(--tl-ink)] sm:text-5xl">
            Where structured deals fit.
          </h2>

          <p className="mt-4 max-w-2xl text-sm leading-7 text-[var(--tl-muted)]">
            One transaction model across independent work, peer-to-peer trade,
            business agreements, and platforms that need structured settlement
            workflows.
          </p>

          <div className="mt-12 grid gap-5 sm:grid-cols-2">
            <UseCaseCard
              image="/marketing/freelancer.jpg"
              imageAlt="Freelancer and client reviewing work on a laptop"
              chip="MILESTONES"
              title="Freelancers and contractors"
              text="A client and contractor agree on scope, deliverables, payment, and milestones. Jasnyx records the agreement and coordinates supported escrow and release actions."
            />

            <UseCaseCard
              image="/marketing/use-p2p.jpg"
              imageAlt="Seller preparing a package for a peer-to-peer order"
              chip="P2P"
              title="P2P commerce"
              text="Help people transact with clearer terms, verifiable funding, agreed conditions, and a structured settlement or cancellation process."
            />

            <UseCaseCard
              image="/marketing/use-b2b.jpg"
              imageAlt="Business team reviewing contracts and payment terms"
              chip="B2B"
              title="B2B transactions"
              text="Coordinate transactions tied to purchase agreements, delivery conditions, project milestones, contractual obligations, or asset exchanges."
            />

            <UseCaseCard
              image="/marketing/marketplace.jpg"
              imageAlt="Product team working on an ecommerce platform"
              chip="API / EMBED"
              title="Marketplaces and software platforms"
              text="Integrate structured deal and settlement workflows into an existing platform instead of building the entire transaction engine internally."
            />
          </div>
        </div>
      </section>

      {/* TECHNOLOGY / RAILS */}
      <section className="border-y border-[var(--tl-line)] bg-[var(--tl-bg-elevated)]">
        <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="grid gap-10 lg:grid-cols-2">
            {/* NON-CUSTODIAL */}
            <div className="rounded-[28px] border border-[var(--tl-line)] bg-[var(--tl-card)] p-7 sm:p-9">
              <p className="tl-eyebrow">Non-custodial by design</p>

              <h2 className="mt-2 text-3xl font-black tracking-tight text-[var(--tl-ink)]">
                Your wallet. Your authorization. No custody.
              </h2>

              <p className="mt-4 text-sm leading-7 text-[var(--tl-muted)]">
                Crypto settlement is live today on Solana Devnet. Participants
                authorize transactions with their own wallets. Assets are
                handled by the relevant on-chain settlement program, not held
                by Jasnyx in a company-controlled wallet.
              </p>

              <div className="mt-7 grid gap-3 sm:grid-cols-3">
                <Mini
                  icon={<LockKeyhole size={17} />}
                  title="Wallet"
                  text="You authorize"
                />
                <Mini
                  icon={<ShieldCheck size={17} />}
                  title="Program"
                  text="Settlement executes"
                />
                <Mini
                  icon={<FileCheck2 size={17} />}
                  title="Record"
                  text="Outcome persists"
                />
              </div>
            </div>

            {/* RAILS */}
            <div className="rounded-[28px] border border-[var(--tl-line)] bg-[var(--tl-card)] p-7 sm:p-9">
              <p className="tl-eyebrow">Built beyond one payment rail</p>

              <h2 className="mt-2 text-3xl font-black tracking-tight text-[var(--tl-ink)]">
                One transaction engine. More ways to fund.
              </h2>

              <div className="mt-7 grid grid-cols-2 gap-3">
                <div className="rounded-2xl border border-[var(--tl-emerald)]/25 bg-[var(--tl-emerald-soft)] p-4">
                  <div className="flex items-center gap-3">
                    <Image
                      src="/icons/solana.svg"
                      alt="Solana"
                      width={28}
                      height={28}
                      className="h-7 w-7"
                    />
                    <div>
                      <p className="font-bold text-[var(--tl-emerald)]">
                        Solana Devnet
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--tl-muted)]">
                        Live today
                      </p>
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl border border-[var(--tl-gold)]/25 bg-[var(--tl-gold-soft)] p-4">
                  <div className="flex items-center gap-3">
                    <Image
                      src="/icons/fiat.svg"
                      alt="Fiat"
                      width={28}
                      height={28}
                      className="h-7 w-7"
                    />
                    <div>
                      <p className="font-bold text-[var(--tl-gold)]">
                        Fiat rails
                      </p>
                      <p className="mt-0.5 text-xs text-[var(--tl-muted)]">
                        In development
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <p className="mt-4 text-xs leading-6 text-[var(--tl-muted)]">
                Funding routes and settlement networks are separate parts of
                the architecture.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* EARLY ACCESS */}
      <section className="border-t border-[var(--tl-line)] bg-[var(--tl-bg-elevated)]">
        <div className="mx-auto max-w-2xl px-4 py-16 text-center sm:px-6">
          <p className="tl-eyebrow">Early access</p>

          <h2 className="mt-2 text-3xl font-black tracking-tight text-[var(--tl-ink)] sm:text-4xl">
            Get notified when crypto deal is live on Solana Mainnet.
          </h2>

          <p className="mt-5 text-xs leading-6 text-[var(--tl-muted)]">
            Solana Devnet live · Telegram bot live · Mainnet and early-access
            updates via waitlist
          </p>

          <WaitlistForm />

          <p className="mt-4 text-[11px] text-[var(--tl-muted)]">
            Prefer to start on devnet now?{" "}
            <Link
              href="/login"
              className="font-semibold text-[var(--tl-emerald)]"
            >
              Create a deal
            </Link>
            {" · "}
            <a
              href="https://t.me/TrustLayerEscrowBot"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-[var(--tl-emerald)]"
            >
              Open Telegram bot
            </a>
            {" · "}
            <Link
              href="/developers"
              className="font-semibold text-[var(--tl-emerald)]"
            >
              Developers
            </Link>
          </p>
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0 [background:radial-gradient(circle_at_50%_0%,rgba(16,185,129,.15),transparent_42%)]" />

        <div className="relative mx-auto max-w-4xl px-4 py-24 text-center sm:px-6">
          <p className="tl-eyebrow">Ready to create the deal?</p>

          <h2 className="mt-3 text-4xl font-black tracking-[-.045em] text-[var(--tl-ink)] sm:text-6xl">
            Your next transaction deserves more than a chat.
          </h2>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/login"
              className="tl-button tl-button-success px-6 py-3.5 text-base no-underline"
            >
              Create a deal <ArrowRight size={17} />
            </Link>

            <Link
              href="/developers"
              className="tl-button tl-button-secondary px-6 py-3.5 text-base no-underline"
            >
              Developers Portal
            </Link>
          </div>

          <p className="mt-5 text-xs text-[var(--tl-muted)]">
            Non-custodial crypto on Solana Devnet · Telegram bot live · Fiat rails in
            development
          </p>
        </div>
      </section>
    </main>
  );
}

/* -------------------------------------------------------------------------- */
/* REUSABLE COMPONENTS                                                        */
/* -------------------------------------------------------------------------- */

function ExchangeParty({
  name,
  description,
}: {
  name: string;
  description: string;
}) {
  return (
    <div className="rounded-2xl border border-[var(--tl-line)] bg-[var(--tl-card)] p-3 text-center">
      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--tl-emerald-soft)] text-[var(--tl-emerald)]">
        <WalletCards size={20} />
      </div>
      <p className="mt-2 text-xs font-bold text-[var(--tl-ink)]">{name}</p>
      <p className="mt-1 text-[10px] text-[var(--tl-muted)]">{description}</p>
    </div>
  );
}

function ProcessCard({
  number,
  title,
  text,
}: {
  number: string;
  title: string;
  text: string;
}) {
  return (
    <div className="rounded-2xl border border-[var(--tl-line)] bg-[var(--tl-card)] p-5">
      <p className="text-xs font-black tracking-[.14em] text-[var(--tl-emerald)]">
        {number}
      </p>
      <h3 className="mt-3 text-lg font-bold text-[var(--tl-ink)]">{title}</h3>
      <p className="mt-2 text-xs leading-6 text-[var(--tl-muted)]">{text}</p>
    </div>
  );
}

function AgentLayer({
  label,
  title,
  description,
  icon,
}: {
  label: string;
  title: string;
  description: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-[var(--tl-line)] bg-[var(--tl-card)] p-5">
      <div className="text-[var(--tl-emerald)]">{icon}</div>
      <p className="mt-4 text-[10px] font-black tracking-[.14em] text-[var(--tl-muted)]">
        {label}
      </p>
      <h3 className="mt-2 text-base font-bold text-[var(--tl-ink)]">
        {title}
      </h3>
      <p className="mt-2 text-xs leading-6 text-[var(--tl-muted)]">
        {description}
      </p>
    </div>
  );
}

function Mini({
  icon,
  title,
  text,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="rounded-2xl border border-[var(--tl-line)] bg-[var(--tl-bg-elevated)] p-4">
      <div className="text-[var(--tl-emerald)]">{icon}</div>
      <p className="mt-3 text-sm font-bold text-[var(--tl-ink)]">{title}</p>
      <p className="mt-1 text-xs text-[var(--tl-muted)]">{text}</p>
    </div>
  );
}

function AudienceCard({
  icon,
  title,
  headline,
  text,
  flow,
  exception,
}: {
  icon: React.ReactNode;
  title: string;
  headline: string;
  text: string;
  flow: string;
  exception: string;
}) {
  return (
    <div className="rounded-[26px] border border-[var(--tl-line)] bg-[var(--tl-card)] p-6">
      <div className="tl-icon">{icon}</div>

      <p className="mt-5 text-xs font-bold uppercase tracking-[.14em] text-[var(--tl-muted)]">
        {title}
      </p>

      <h3 className="mt-2 text-2xl font-black tracking-tight text-[var(--tl-ink)]">
        {headline}
      </h3>

      <p className="mt-3 text-sm leading-6 text-[var(--tl-muted)]">{text}</p>

      <div className="mt-6 rounded-xl border border-[var(--tl-emerald)]/20 bg-[var(--tl-emerald-soft)] px-3 py-3 text-center text-[10px] font-black leading-5 tracking-wide text-[var(--tl-emerald)]">
        {flow}
      </div>

      <div className="mt-2 rounded-xl border border-[var(--tl-gold)]/20 bg-[var(--tl-gold-soft)] px-3 py-3 text-center text-[10px] font-black leading-5 tracking-wide text-[var(--tl-gold)]">
        {exception}
      </div>
    </div>
  );
}

function UseCaseCard({
  image,
  imageAlt,
  chip,
  title,
  text,
}: {
  image: string;
  imageAlt: string;
  chip: string;
  title: string;
  text: string;
}) {
  return (
    <article className="overflow-hidden rounded-[26px] border border-[var(--tl-line)] bg-[var(--tl-card)]">
      <div className="relative aspect-[16/10] overflow-hidden bg-[var(--tl-bg-elevated)]">
        <Image
          src={image}
          alt={imageAlt}
          fill
          className="object-cover"
          sizes="(max-width: 640px) 100vw, 50vw"
        />

        <span className="absolute left-4 top-4 rounded-full border border-white/15 bg-[#05070a]/75 px-3 py-1 text-[10px] font-black tracking-wide text-[var(--tl-emerald)] backdrop-blur-md">
          {chip}
        </span>
      </div>

      <div className="p-6">
        <h3 className="text-xl font-black tracking-tight text-[var(--tl-ink)]">
          {title}
        </h3>

        <p className="mt-3 text-sm leading-6 text-[var(--tl-muted)]">{text}</p>
      </div>
    </article>
  );
}