import Link from "next/link";
import {
  formatAuEq,
  formatExchange,
  formatInterceptSummary,
  formatMarketCap,
  formatTimeAgo,
} from "@/lib/format";
import type { LeaderboardRow } from "@/lib/leaderboard";
import { OreScoreBadge } from "@/components/OreScoreBadge";

export interface LeaderboardTableProps {
  rows: LeaderboardRow[];
}

export function LeaderboardTable({ rows }: LeaderboardTableProps) {
  if (rows.length === 0) {
    return <EmptyState />;
  }

  return (
    <div className="border border-[--color-border] rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[--color-muted] text-xs uppercase tracking-wider text-neutral-500">
            <tr>
              <Th className="text-center w-12">#</Th>
              <Th className="text-center w-16">Score</Th>
              <Th>Company</Th>
              <Th>Intercept</Th>
              <Th className="text-right">AuEq</Th>
              <Th className="text-right hidden md:table-cell">Mkt Cap</Th>
              <Th className="text-right">When</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <Row key={row.intercept_id} row={row} rank={i + 1} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Row({ row, rank }: { row: LeaderboardRow; rank: number }) {
  const intercept = formatInterceptSummary({
    grade: row.grade,
    gradeUnit: row.grade_unit,
    commodity: row.commodity,
    widthMeters: row.width_m,
    fromMeters: row.from_m,
    toMeters: row.to_m,
  });

  return (
    <tr className="border-t border-[--color-border] hover:bg-[--color-muted]/40 transition-colors">
      <Td className="text-center">
        <RankBadge rank={rank} />
      </Td>
      <Td className="text-center">
        <OreScoreBadge score={row.ore_score} />
      </Td>
      <Td>
        <Link
          href={`/company/${row.company_exchange.toLowerCase()}/${row.company_ticker}`}
          className="flex flex-col group"
        >
          <span
            className="font-medium text-white truncate max-w-[16rem] group-hover:text-[--color-accent] transition-colors flex items-center gap-1.5"
            title={row.company_name}
          >
            <span className="truncate">{row.company_name}</span>
            {row.under_active_promotion && <PromotedBadge />}
          </span>
          <span className="text-xs font-mono text-neutral-500">
            {formatExchange(row.company_exchange)}:{row.company_ticker}
            {row.hole_id ? ` · ${row.hole_id}` : ""}
            {row.project_name ? ` · ${row.project_name}` : ""}
          </span>
        </Link>
      </Td>
      <Td>
        <a
          href={row.release_url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-neutral-200 hover:text-[--color-accent] transition-colors"
          title={row.release_title}
        >
          <span className="font-mono">{intercept}</span>
          <span className="ml-2 text-xs text-neutral-600">↗</span>
        </a>
      </Td>
      <Td className="text-right font-mono tabular-nums text-neutral-300">
        {formatAuEq(row.au_eq_g_t)}
      </Td>
      <Td className="text-right font-mono tabular-nums text-neutral-400 hidden md:table-cell">
        {formatMarketCap(row.company_market_cap_cad)}
      </Td>
      <Td className="text-right text-neutral-500 whitespace-nowrap">
        {formatTimeAgo(row.intercept_published_at)}
      </Td>
    </tr>
  );
}

function PromotedBadge() {
  // Subtle, neutral marker. Clicking the company name goes to the profile
  // page where the full promotional context is shown. We deliberately avoid
  // language like "pump" or "promoter" — decisions.md row 17 + 21.
  return (
    <span
      title="Issuer has an active marketing or IR engagement. See Promo Watch."
      aria-label="Under active promotion"
      className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300 text-[10px] font-mono uppercase tracking-wider"
    >
      <span className="size-1 rounded-full bg-amber-300" />
      Promo
    </span>
  );
}

function RankBadge({ rank }: { rank: number }) {
  const palette =
    rank === 1
      ? "bg-amber-400/20 text-amber-300 border-amber-400/40"
      : rank === 2
        ? "bg-neutral-400/15 text-neutral-300 border-neutral-400/30"
        : rank === 3
          ? "bg-orange-700/20 text-orange-400 border-orange-700/40"
          : "text-neutral-500";
  const className =
    rank <= 3
      ? `inline-flex items-center justify-center size-7 rounded-full border ${palette} font-mono text-xs font-bold`
      : `inline-flex items-center justify-center size-7 ${palette} font-mono text-xs`;
  return <span className={className}>{rank}</span>;
}

function Th({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return <th className={`px-3 py-2.5 text-left font-medium ${className}`}>{children}</th>;
}

function Td({ className = "", children }: { className?: string; children: React.ReactNode }) {
  return <td className={`px-3 py-3 align-middle ${className}`}>{children}</td>;
}

function EmptyState() {
  return (
    <div className="border border-dashed border-[--color-border] rounded-xl p-12 text-center text-neutral-500">
      <div className="text-base text-neutral-300 font-medium">
        No drill results yet for this window.
      </div>
      <div className="mt-2 text-sm max-w-md mx-auto">
        The morning digest cron populates results twice a day. If this is a
        fresh deployment, results will start appearing after the next run.
      </div>
    </div>
  );
}
