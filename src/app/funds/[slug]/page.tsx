import Link from "next/link";
import { notFound } from "next/navigation";
import { getFundDetail } from "@/lib/funds/queries";
import { FundNavChart } from "@/components/FundNavChart";
import {
  formatCad,
  formatExchange,
  formatPct,
  formatSharePrice,
  formatTimeAgo,
} from "@/lib/format";
import type {
  EnrichedClosedPosition,
  EnrichedOpenPosition,
} from "@/lib/funds/queries";

export const dynamic = "force-dynamic";

export default async function FundDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const detail = await getFundDetail(slug);
  if (!detail) notFound();

  const positive = (detail.returnPct ?? 0) >= 0;

  return (
    <div className="space-y-6">
      <nav className="text-xs text-neutral-500">
        <Link href="/funds" className="hover:text-[--color-accent]">
          Portfolio
        </Link>
        <span className="mx-2 text-neutral-700">/</span>
        <span className="text-neutral-300">{detail.fund.name}</span>
      </nav>

      <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            {detail.fund.name}
          </h1>
          {detail.fund.tagline && (
            <p className="text-sm text-neutral-400 mt-1 max-w-xl">
              {detail.fund.tagline}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          <Stat label="NAV" value={formatCad(detail.totalNavCad)} />
          <Stat
            label="Return"
            value={formatPct(detail.returnPct)}
            tone={positive ? "pos" : "neg"}
          />
          <Stat label="Cash" value={formatCad(detail.cashCad)} />
          <Stat
            label="Holdings"
            value={formatCad(detail.holdingsValueCad)}
          />
        </div>
      </header>

      <FundNavChart
        points={detail.navHistory.map((p) => ({
          date: p.date,
          nav: p.nav,
          gdxj: p.gdxj,
          xau: p.xau,
        }))}
        startingNav={detail.fund.startingNavCad}
      />

      <RulesSummary detail={detail} />

      <Section title={`Open positions (${detail.open.length})`}>
        {detail.open.length === 0 ? (
          <EmptyState message="No open positions yet. New buys queue the morning after a qualifying OreScore." />
        ) : (
          <OpenPositionsTable positions={detail.open} slug={detail.fund.slug} />
        )}
      </Section>

      <Section title={`Closed trades (${detail.closed.length})`}>
        {detail.closed.length === 0 ? (
          <EmptyState message="No closed trades yet." />
        ) : (
          <ClosedPositionsTable
            positions={detail.closed}
            slug={detail.fund.slug}
          />
        )}
      </Section>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Sections
// -----------------------------------------------------------------------------

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <h2 className="text-sm uppercase tracking-wider text-neutral-500 font-semibold">
        {title}
      </h2>
      {children}
    </section>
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
    <div className="flex flex-col items-end leading-tight px-3 border-r border-[--color-border] pr-4 last:border-r-0">
      <span className="text-[10px] uppercase tracking-wider text-neutral-500">
        {label}
      </span>
      <span className={`font-mono font-semibold tabular-nums ${color}`}>
        {value}
      </span>
    </div>
  );
}

function RulesSummary({
  detail,
}: {
  detail: Awaited<ReturnType<typeof getFundDetail>> & object;
}) {
  const entry = detail.currentRules.rules.entry;
  const commodity =
    entry.commodity_whitelist == null
      ? "any"
      : entry.commodity_whitelist.join(", ");
  return (
    <div className="border border-[--color-border] rounded-xl p-4 text-xs text-neutral-400 grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2">
      <RuleRow label="OreScore ≥" value={String(entry.ore_score_min)} />
      <RuleRow label="Commodity" value={commodity} />
      <RuleRow
        label="Max mkt cap"
        value={formatCad(entry.max_market_cap_cad)}
      />
      <RuleRow
        label="Position size"
        value={formatCad(entry.position_size_cad)}
      />
      <div className="col-span-2 sm:col-span-4 pt-1 border-t border-[--color-border] text-neutral-500">
        Rule version <span className="font-mono text-neutral-300">v{detail.currentRules.version}</span> ·{" "}
        <Link
          href="/funds/rules"
          className="underline hover:text-[--color-accent]"
        >
          full rulebook
        </Link>
      </div>
    </div>
  );
}

function RuleRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider text-neutral-600">
        {label}
      </div>
      <div className="font-mono text-neutral-200 tabular-nums">{value}</div>
    </div>
  );
}

// -----------------------------------------------------------------------------
// Tables
// -----------------------------------------------------------------------------

function OpenPositionsTable({
  positions,
  slug,
}: {
  positions: EnrichedOpenPosition[];
  slug: string;
}) {
  return (
    <div className="border border-[--color-border] rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[--color-muted] text-xs uppercase tracking-wider text-neutral-500">
            <tr>
              <Th>Company</Th>
              <Th className="text-right">Entry</Th>
              <Th className="text-right">Current</Th>
              <Th className="text-right">P/L</Th>
              <Th className="text-right hidden md:table-cell">Tiers</Th>
              <Th className="text-right">Days</Th>
              <Th className="text-right">Opened</Th>
            </tr>
          </thead>
          <tbody>
            {positions.map((p) => {
              const positive = (p.unrealizedPnlPct ?? 0) >= 0;
              return (
                <tr
                  key={p.tradeGroupId}
                  className="border-t border-[--color-border] hover:bg-[--color-muted]/40"
                >
                  <Td>
                    <Link
                      href={`/funds/${slug}/trades/${p.tradeGroupId}`}
                      className="flex flex-col group"
                    >
                      <span className="font-medium text-white group-hover:text-[--color-accent] transition-colors truncate max-w-[16rem]">
                        {p.companyName}
                      </span>
                      <span className="text-xs font-mono text-neutral-500">
                        {formatExchange(p.companyExchange)}:{p.companyTicker}
                      </span>
                    </Link>
                  </Td>
                  <Td className="text-right font-mono tabular-nums text-neutral-300">
                    {formatSharePrice(p.entryPrice)}
                  </Td>
                  <Td className="text-right font-mono tabular-nums text-neutral-300">
                    {formatSharePrice(p.currentPrice)}
                  </Td>
                  <Td
                    className={`text-right font-mono tabular-nums ${
                      positive ? "text-emerald-300" : "text-red-300"
                    }`}
                  >
                    {formatPct(p.unrealizedPnlPct)}
                  </Td>
                  <Td className="text-right text-xs text-neutral-500 hidden md:table-cell">
                    {p.tiersTaken.length === 0
                      ? "—"
                      : p.tiersTaken
                          .filter((t) => t.startsWith("tier_"))
                          .map((t) => t.replace("tier_", "T"))
                          .join(" ")}
                  </Td>
                  <Td className="text-right text-neutral-500 font-mono tabular-nums">
                    {p.daysHeld}
                  </Td>
                  <Td className="text-right text-neutral-500 whitespace-nowrap">
                    {formatTimeAgo(p.openedOn)}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ClosedPositionsTable({
  positions,
  slug,
}: {
  positions: EnrichedClosedPosition[];
  slug: string;
}) {
  return (
    <div className="border border-[--color-border] rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[--color-muted] text-xs uppercase tracking-wider text-neutral-500">
            <tr>
              <Th>Company</Th>
              <Th className="text-right">Entry</Th>
              <Th className="text-right">Exit (blended)</Th>
              <Th className="text-right">Realized</Th>
              <Th className="text-right hidden md:table-cell">Exit rules</Th>
              <Th className="text-right">Days</Th>
              <Th className="text-right">Closed</Th>
            </tr>
          </thead>
          <tbody>
            {positions.map((p) => {
              const positive = p.realizedPnlPct >= 0;
              return (
                <tr
                  key={p.tradeGroupId}
                  className="border-t border-[--color-border] hover:bg-[--color-muted]/40"
                >
                  <Td>
                    <Link
                      href={`/funds/${slug}/trades/${p.tradeGroupId}`}
                      className="flex flex-col group"
                    >
                      <span className="font-medium text-white group-hover:text-[--color-accent] transition-colors truncate max-w-[16rem]">
                        {p.companyName}
                      </span>
                      <span className="text-xs font-mono text-neutral-500">
                        {formatExchange(p.companyExchange)}:{p.companyTicker}
                      </span>
                    </Link>
                  </Td>
                  <Td className="text-right font-mono tabular-nums text-neutral-300">
                    {formatSharePrice(p.entryPrice)}
                  </Td>
                  <Td className="text-right font-mono tabular-nums text-neutral-300">
                    {formatSharePrice(p.blendedExitPrice)}
                  </Td>
                  <Td
                    className={`text-right font-mono tabular-nums ${
                      positive ? "text-emerald-300" : "text-red-300"
                    }`}
                  >
                    {formatPct(p.realizedPnlPct)}
                  </Td>
                  <Td className="text-right text-xs text-neutral-500 hidden md:table-cell">
                    {p.exitRules.length === 0 ? "—" : p.exitRules.join(", ")}
                  </Td>
                  <Td className="text-right text-neutral-500 font-mono tabular-nums">
                    {p.daysHeld}
                  </Td>
                  <Td className="text-right text-neutral-500 whitespace-nowrap">
                    {formatTimeAgo(p.closedOn)}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="border border-dashed border-[--color-border] rounded-xl p-8 text-center text-neutral-500 text-sm">
      {message}
    </div>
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
  return <td className={`px-3 py-3 align-middle ${className}`}>{children}</td>;
}
