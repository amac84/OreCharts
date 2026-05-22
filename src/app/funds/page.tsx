import Link from "next/link";
import { listFunds } from "@/lib/funds/queries";
import { formatCad, formatPct } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function FundsIndexPage() {
  const funds = await listFunds();

  return (
    <div className="space-y-6">
      <Header />
      {funds.length === 0 ? (
        <EmptyState />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {funds.map((f) => (
            <FundCard key={f.fund.id} overview={f} />
          ))}
        </div>
      )}
      <Disclaimer />
    </div>
  );
}

function EmptyState() {
  return (
    <div className="border border-dashed border-[--color-border] rounded-xl p-10 text-center text-neutral-500 text-sm">
      <div className="text-base text-neutral-300 font-medium">
        No funds configured.
      </div>
      <div className="mt-2 max-w-md mx-auto">
        Run the latest Supabase migration (
        <span className="font-mono text-xs">20260419000000_house_funds.sql</span>
        ) to seed the three house funds.
      </div>
    </div>
  );
}

function Header() {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-4">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
          OreCharts House Portfolios
        </h1>
        <p className="text-sm text-neutral-400 max-w-2xl">
          Three mock portfolios driven entirely by OreScore. Every trade is
          queued mechanically by the rules, filled at the next trading day&apos;s
          open, and published here in real time. No hindsight, no edits.
        </p>
      </div>
      <Link
        href="/funds/rules"
        className="inline-flex items-center gap-1 text-xs sm:text-sm text-neutral-400 hover:text-[--color-accent] transition-colors border border-[--color-border] rounded-md px-3 py-1.5"
      >
        View rulebook ↗
      </Link>
    </div>
  );
}

function FundCard({
  overview,
}: {
  overview: Awaited<ReturnType<typeof listFunds>>[number];
}) {
  const { fund, latestNav, returnPct, openPositions, lastTradeDate } = overview;
  const positive = (returnPct ?? 0) >= 0;

  return (
    <Link
      href={`/funds/${fund.slug}`}
      className="group block border border-[--color-border] rounded-xl bg-[--color-muted]/40 hover:bg-[--color-muted]/70 transition-colors p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-base font-semibold text-neutral-100 group-hover:text-[--color-accent] transition-colors">
            {fund.name}
          </div>
          {fund.tagline && (
            <div className="text-xs text-neutral-500 mt-0.5">{fund.tagline}</div>
          )}
        </div>
        <span className="text-[10px] uppercase tracking-wider text-neutral-600 font-mono">
          {fund.slug}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 mt-5">
        <Stat label="NAV" value={formatCad(latestNav)} />
        <Stat
          label="Return"
          value={formatPct(returnPct)}
          tone={positive ? "pos" : "neg"}
        />
        <Stat label="Open positions" value={openPositions.toString()} />
        <Stat
          label="Last trade"
          value={lastTradeDate ? lastTradeDate : "—"}
        />
      </div>

      <div className="mt-4 text-xs text-neutral-500 leading-snug">
        {fund.description}
      </div>
    </Link>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "pos" | "neg";
}) {
  const color =
    tone === "pos"
      ? "text-emerald-300"
      : tone === "neg"
        ? "text-red-300"
        : "text-neutral-100";
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-neutral-500">
        {label}
      </div>
      <div className={`font-mono font-semibold tabular-nums ${color}`}>
        {value}
      </div>
    </div>
  );
}

function Disclaimer() {
  return (
    <div className="border border-[--color-border] rounded-xl p-4 bg-[--color-muted]/30">
      <div className="text-xs text-neutral-400 leading-relaxed">
        <strong className="text-neutral-200">Mock portfolios.</strong>{" "}
        These funds are paper trades executed at public closing and opening
        prices from Yahoo Finance. No real capital, no execution friction, no
        liquidity constraints. Past performance — even real past performance —
        never predicts future results. See the{" "}
        <Link href="/funds/rules" className="underline hover:text-[--color-accent]">
          rulebook
        </Link>{" "}
        for the exact decision logic behind every trade.
      </div>
    </div>
  );
}
