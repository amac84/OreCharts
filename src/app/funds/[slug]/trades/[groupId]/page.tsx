import Link from "next/link";
import { notFound } from "next/navigation";
import { getTradeGroup } from "@/lib/funds/queries";
import { OreScoreBadge } from "@/components/OreScoreBadge";
import {
  formatCad,
  formatExchange,
  formatInterceptSummary,
  formatPct,
  formatSharePrice,
} from "@/lib/format";
import type { GradeUnit } from "@/lib/au-eq";

export const dynamic = "force-dynamic";

export default async function TradeDetailPage({
  params,
}: {
  params: Promise<{ slug: string; groupId: string }>;
}) {
  const { slug, groupId } = await params;
  const group = await getTradeGroup({ slug, groupId });
  if (!group) notFound();

  const { fund, company, open, closes, drillIntercept, ruleVersion } = group;

  const sharesOpened = open ? Number(open.shares) : 0;
  const sharesClosed = closes.reduce((acc, c) => acc + Number(c.shares), 0);
  const sharesRemaining = Math.max(0, sharesOpened - sharesClosed);
  const entryPrice = open?.price != null ? Number(open.price) : 0;
  const costBasis = open?.notional_cad != null ? Number(open.notional_cad) : 0;
  const realized = closes.reduce(
    (acc, c) => acc + Number(c.notional_cad ?? 0),
    0,
  );
  const blendedExit =
    sharesClosed > 0 ? realized / sharesClosed : null;
  const realizedPnl = realized - (sharesClosed * entryPrice);
  const realizedPnlPct =
    entryPrice > 0 && sharesClosed > 0
      ? (realized / (sharesClosed * entryPrice)) - 1
      : null;

  return (
    <div className="space-y-6">
      <nav className="text-xs text-neutral-500">
        <Link href="/funds" className="hover:text-[--color-accent]">
          Portfolio
        </Link>
        <span className="mx-2 text-neutral-700">/</span>
        <Link
          href={`/funds/${fund.slug}`}
          className="hover:text-[--color-accent]"
        >
          {fund.name}
        </Link>
        <span className="mx-2 text-neutral-700">/</span>
        <span className="text-neutral-300">Trade</span>
      </nav>

      <header className="space-y-2">
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            {company?.name ?? "Trade"}
          </h1>
          {company && (
            <span className="text-xs font-mono text-neutral-500">
              {formatExchange(company.exchange)}:{company.ticker}
            </span>
          )}
          {open?.note === "backfill" && <BackfillBadge />}
        </div>
        <div className="text-xs text-neutral-500">
          Trade ID <span className="font-mono text-neutral-400">{groupId.slice(0, 8)}</span>
          {" · "}
          Rule version <span className="font-mono text-neutral-400">v{ruleVersion}</span>
        </div>
      </header>

      {/* Summary stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatBox label="Entry price" value={formatSharePrice(entryPrice)} />
        <StatBox label="Shares bought" value={formatShares(sharesOpened)} />
        <StatBox label="Cost basis" value={formatCad(costBasis)} />
        <StatBox
          label="Shares remaining"
          value={formatShares(sharesRemaining)}
          tone={sharesRemaining > 0 ? undefined : "dim"}
        />
        {blendedExit != null && (
          <StatBox
            label="Blended exit"
            value={formatSharePrice(blendedExit)}
          />
        )}
        {sharesClosed > 0 && (
          <StatBox
            label="Realized P/L"
            value={formatCad(realizedPnl)}
            tone={realizedPnl >= 0 ? "pos" : "neg"}
          />
        )}
        {realizedPnlPct != null && (
          <StatBox
            label="Realized %"
            value={formatPct(realizedPnlPct)}
            tone={realizedPnlPct >= 0 ? "pos" : "neg"}
          />
        )}
      </div>

      {/* Drill thesis */}
      {drillIntercept && (
        <section className="space-y-3">
          <h2 className="text-sm uppercase tracking-wider text-neutral-500 font-semibold">
            Entry thesis — drill result
          </h2>
          <div className="border border-[--color-border] rounded-xl p-4 bg-[--color-muted]/40">
            <div className="flex flex-wrap items-center gap-3">
              <OreScoreBadge score={drillIntercept.ore_score} />
              <span className="font-mono text-neutral-200 text-sm">
                {formatInterceptSummary({
                  grade: drillIntercept.grade,
                  gradeUnit: drillIntercept.grade_unit as GradeUnit,
                  commodity: drillIntercept.commodity,
                  widthMeters: drillIntercept.width_m,
                })}
              </span>
              {drillIntercept.hole_id && (
                <span className="text-xs font-mono text-neutral-500">
                  · {drillIntercept.hole_id}
                </span>
              )}
              {drillIntercept.project_name && (
                <span className="text-xs font-mono text-neutral-500">
                  · {drillIntercept.project_name}
                </span>
              )}
            </div>
            <div className="mt-3 text-xs text-neutral-500">
              Published{" "}
              {new Date(drillIntercept.intercept_published_at).toLocaleDateString(
                "en-CA",
                { year: "numeric", month: "short", day: "2-digit" },
              )}
              {drillIntercept.release_url && (
                <>
                  {" · "}
                  <a
                    href={drillIntercept.release_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-[--color-accent]"
                  >
                    press release ↗
                  </a>
                </>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Trade timeline */}
      <section className="space-y-3">
        <h2 className="text-sm uppercase tracking-wider text-neutral-500 font-semibold">
          Trade log
        </h2>
        <div className="border border-[--color-border] rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-[--color-muted] text-xs uppercase tracking-wider text-neutral-500">
              <tr>
                <Th>Date</Th>
                <Th>Action</Th>
                <Th>Rule</Th>
                <Th className="text-right">Shares</Th>
                <Th className="text-right">Price</Th>
                <Th className="text-right">Notional</Th>
              </tr>
            </thead>
            <tbody>
              {open && <TradeRow row={open} label="Open" />}
              {closes.map((c) => (
                <TradeRow key={c.id} row={c} label="Close" />
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Building blocks
// -----------------------------------------------------------------------------

function BackfillBadge() {
  return (
    <span
      title="Simulated retroactively using the fund's published rules and historical Yahoo Finance prices. See the rulebook for details."
      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[10px] font-mono uppercase tracking-wider"
    >
      <span className="size-1 rounded-full bg-amber-300" />
      Backfilled
    </span>
  );
}

function StatBox({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "pos" | "neg" | "dim";
}) {
  const color =
    tone === "pos"
      ? "text-emerald-300"
      : tone === "neg"
        ? "text-red-300"
        : tone === "dim"
          ? "text-neutral-500"
          : "text-neutral-100";
  return (
    <div className="border border-[--color-border] rounded-xl p-3 bg-[--color-muted]/30">
      <div className="text-[10px] uppercase tracking-wider text-neutral-500">
        {label}
      </div>
      <div className={`font-mono font-semibold tabular-nums ${color}`}>
        {value}
      </div>
    </div>
  );
}

function TradeRow({
  row,
  label,
}: {
  row: {
    queued_at: string;
    executed_on: string | null;
    shares: number | string;
    price: number | string | null;
    notional_cad: number | string | null;
    entry_rule_id: string | null;
    exit_rule_id: string | null;
  };
  label: string;
}) {
  const shares = Number(row.shares);
  const price = row.price == null ? null : Number(row.price);
  const notional = row.notional_cad == null ? null : Number(row.notional_cad);
  return (
    <tr className="border-t border-[--color-border]">
      <Td className="whitespace-nowrap">
        <span className="text-neutral-300">
          {row.executed_on ?? row.queued_at.slice(0, 10)}
        </span>
      </Td>
      <Td>
        <span
          className={`inline-flex px-2 py-0.5 rounded-md border text-xs font-mono ${
            label === "Open"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              : "border-red-500/30 bg-red-500/10 text-red-300"
          }`}
        >
          {label.toUpperCase()}
        </span>
      </Td>
      <Td className="font-mono text-xs text-neutral-400">
        {row.entry_rule_id ?? row.exit_rule_id ?? "—"}
      </Td>
      <Td className="text-right font-mono tabular-nums text-neutral-300">
        {formatShares(shares)}
      </Td>
      <Td className="text-right font-mono tabular-nums text-neutral-300">
        {formatSharePrice(price)}
      </Td>
      <Td className="text-right font-mono tabular-nums text-neutral-300">
        {notional == null ? "—" : formatCad(notional)}
      </Td>
    </tr>
  );
}

function Th({
  className = "",
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return <th className={`px-3 py-2.5 text-left font-medium ${className}`}>{children}</th>;
}

function Td({
  className = "",
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return <td className={`px-3 py-2.5 align-middle ${className}`}>{children}</td>;
}

function formatShares(n: number): string {
  if (!Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("en-CA", {
    maximumFractionDigits: 2,
  }).format(n);
}
