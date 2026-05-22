import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUserId } from "@/lib/auth";
import { getPortfolio, type PortfolioPosition } from "@/lib/portfolios";
import { fetchQuotes } from "@/lib/stock-data";
import { AddPositionForm } from "@/components/AddPositionForm";
import {
  DeletePortfolioButton,
  DeletePositionButton,
} from "@/components/DeleteButton";
import { formatExchange } from "@/lib/format";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function PortfolioDetailPage({ params }: PageProps) {
  const { id } = await params;
  const userId = await requireUserId();
  const portfolio = await getPortfolio(userId, id);
  if (!portfolio) notFound();

  const priceMap = await loadCurrentPrices(portfolio.positions);
  const rows = portfolio.positions.map((p) => {
    const current = priceMap.get(`${p.exchange}:${p.ticker}`) ?? null;
    return buildPositionRow(p, current);
  });

  const totals = rows.reduce(
    (acc, r) => {
      acc.cost += r.cost;
      if (r.value != null) acc.value += r.value;
      return acc;
    },
    { cost: 0, value: 0 },
  );
  const totalReturn = totals.cost > 0 ? (totals.value - totals.cost) / totals.cost : 0;
  const totalReturnAbs = totals.value - totals.cost;

  return (
    <div className="space-y-6 max-w-5xl">
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <Link
            href="/portfolios"
            className="text-xs text-neutral-500 hover:text-neutral-300"
          >
            ← All portfolios
          </Link>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight mt-1">
            {portfolio.name}
          </h1>
          <div className="text-xs text-neutral-500 mt-0.5">
            Created {new Date(portfolio.created_at).toLocaleDateString("en-CA")}
          </div>
        </div>
        <DeletePortfolioButton portfolioId={portfolio.id} />
      </header>

      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat label="Cost" value={fmt(totals.cost)} />
        <Stat label="Value" value={fmt(totals.value)} />
        <Stat
          label="Return"
          value={fmtReturn(totalReturnAbs)}
          tone={toneFor(totalReturnAbs)}
        />
        <Stat
          label="Return %"
          value={fmtPct(totalReturn)}
          tone={toneFor(totalReturn)}
        />
      </section>

      <section>
        <AddPositionForm portfolioId={portfolio.id} />
      </section>

      <section className="space-y-2">
        <h2 className="text-xs uppercase tracking-wider text-neutral-500">
          Positions ({rows.length})
        </h2>
        {rows.length === 0 ? (
          <div className="border border-dashed border-[--color-border] rounded-xl p-10 text-center text-neutral-500 text-sm">
            No positions yet. Add one above.
          </div>
        ) : (
          <div className="border border-[--color-border] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[--color-muted] text-xs uppercase tracking-wider text-neutral-500">
                  <tr>
                    <Th>Company</Th>
                    <Th className="text-right">Shares</Th>
                    <Th className="text-right">Buy price</Th>
                    <Th className="text-right">Last</Th>
                    <Th className="text-right">Value</Th>
                    <Th className="text-right">P&amp;L</Th>
                    <Th className="text-right"><span className="sr-only">Actions</span></Th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr
                      key={r.position.id}
                      className="border-t border-[--color-border] hover:bg-[--color-muted]/40 transition-colors"
                    >
                      <Td>
                        <Link
                          href={`/company/${r.position.exchange.toLowerCase()}/${r.position.ticker}`}
                          className="group flex flex-col"
                        >
                          <span className="font-medium text-neutral-100 group-hover:text-[--color-accent]">
                            {r.position.company_name}
                          </span>
                          <span className="text-xs font-mono text-neutral-500">
                            {formatExchange(r.position.exchange)}:
                            {r.position.ticker} · bought{" "}
                            {new Date(r.position.buy_date).toLocaleDateString(
                              "en-CA",
                            )}
                          </span>
                        </Link>
                      </Td>
                      <Td className="text-right font-mono tabular-nums">
                        {formatShares(r.position.shares)}
                      </Td>
                      <Td className="text-right font-mono tabular-nums text-neutral-400">
                        {fmt(r.position.buy_price)}
                      </Td>
                      <Td className="text-right font-mono tabular-nums">
                        {r.current != null ? fmt(r.current) : "—"}
                      </Td>
                      <Td className="text-right font-mono tabular-nums">
                        {r.value != null ? fmt(r.value) : "—"}
                      </Td>
                      <Td className="text-right font-mono tabular-nums">
                        <div
                          className={
                            r.pnl != null
                              ? r.pnl > 0
                                ? "text-emerald-400"
                                : r.pnl < 0
                                  ? "text-red-400"
                                  : "text-neutral-400"
                              : "text-neutral-500"
                          }
                        >
                          {r.pnl != null ? fmtReturn(r.pnl) : "—"}
                          {r.pnlPct != null && (
                            <div className="text-[11px] opacity-70">
                              {fmtPct(r.pnlPct)}
                            </div>
                          )}
                        </div>
                      </Td>
                      <Td className="text-right">
                        <DeletePositionButton positionId={r.position.id} />
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function loadCurrentPrices(
  positions: PortfolioPosition[],
): Promise<Map<string, number>> {
  if (positions.length === 0) return new Map();
  // Dedupe so we don't hit Yahoo twice for the same symbol.
  const seen = new Set<string>();
  const pairs: Array<{ ticker: string; exchange: PortfolioPosition["exchange"] }> = [];
  for (const p of positions) {
    const key = `${p.exchange}:${p.ticker}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push({ ticker: p.ticker, exchange: p.exchange });
  }
  const quotes = await fetchQuotes(pairs);
  const map = new Map<string, number>();
  for (const q of quotes) {
    if (q.price != null) map.set(`${q.exchange}:${q.ticker}`, q.price);
  }
  return map;
}

interface PositionRow {
  position: PortfolioPosition;
  current: number | null;
  cost: number;
  value: number | null;
  pnl: number | null;
  pnlPct: number | null;
}

function buildPositionRow(
  position: PortfolioPosition,
  current: number | null,
): PositionRow {
  const cost = position.shares * position.buy_price;
  const value = current != null ? position.shares * current : null;
  const pnl = value != null ? value - cost : null;
  const pnlPct = pnl != null && cost > 0 ? pnl / cost : null;
  return { position, current, cost, value, pnl, pnlPct };
}

function fmt(value: number): string {
  return new Intl.NumberFormat("en-CA", {
    style: "currency",
    currency: "CAD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function fmtReturn(value: number): string {
  const formatted = fmt(Math.abs(value));
  if (value > 0) return `+${formatted}`;
  if (value < 0) return `-${formatted}`;
  return formatted;
}

function fmtPct(value: number): string {
  const sign = value > 0 ? "+" : value < 0 ? "" : "";
  return `${sign}${(value * 100).toFixed(2)}%`;
}

function toneFor(value: number): StatTone {
  if (value > 0) return "up";
  if (value < 0) return "down";
  return "neutral";
}

function formatShares(n: number): string {
  return new Intl.NumberFormat("en-CA", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  }).format(n);
}

type StatTone = "up" | "down" | "neutral";
function Stat({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: string;
  tone?: StatTone;
}) {
  const color =
    tone === "up"
      ? "text-emerald-400"
      : tone === "down"
        ? "text-red-400"
        : "text-neutral-100";
  return (
    <div className="rounded-lg border border-[--color-border] bg-[--color-muted]/40 px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-neutral-500">
        {label}
      </div>
      <div
        className={`mt-0.5 font-mono font-semibold tabular-nums text-sm ${color}`}
      >
        {value}
      </div>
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
