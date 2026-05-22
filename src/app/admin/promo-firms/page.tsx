import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import {
  formatPromoSpend,
  getFirmAggregates,
  getFirmIssuers,
} from "@/lib/promo";
import { formatExchange } from "@/lib/format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin — Promo firm aggregates",
  robots: { index: false, follow: false },
};

export default async function AdminPromoFirmsPage({
  searchParams,
}: {
  searchParams: Promise<{ firm?: string }>;
}) {
  await requireAdmin();

  const { firm } = await searchParams;
  const [aggregates, issuers] = await Promise.all([
    getFirmAggregates({ limit: 200 }),
    firm ? getFirmIssuers(firm) : Promise.resolve([]),
  ]);

  const selectedAggregate = firm
    ? aggregates.find((a) => a.firm_normalized === firm) ?? null
    : null;

  return (
    <div className="space-y-6">
      <header className="space-y-1 max-w-3xl">
        <div className="text-xs text-neutral-500 uppercase tracking-wider">
          Admin · Promo Watch
        </div>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
          Firm aggregates
        </h1>
        <p className="text-sm text-neutral-400">
          Admin-only rollup of every IR / marketing firm we&apos;ve seen
          engaged by a Canadian junior. Click a firm to see which issuers it
          has contracted with. Access is restricted to{" "}
          <span className="font-mono">ADMIN_EMAILS</span> — nothing here is
          public. See decision log rows 19 &amp; 21.
        </p>
      </header>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-neutral-300 uppercase tracking-wider">
          Firms ({aggregates.length})
        </h2>
        <FirmAggregatesTable
          aggregates={aggregates}
          selectedFirm={firm ?? null}
        />
      </section>

      {firm && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-neutral-300 uppercase tracking-wider">
            Issuers for{" "}
            <span className="text-white">
              {selectedAggregate?.firm_name_sample ?? firm}
            </span>
          </h2>
          <IssuersTable firm={firm} issuers={issuers} />
        </section>
      )}
    </div>
  );
}

function FirmAggregatesTable({
  aggregates,
  selectedFirm,
}: {
  aggregates: Awaited<ReturnType<typeof getFirmAggregates>>;
  selectedFirm: string | null;
}) {
  if (aggregates.length === 0) {
    return (
      <div className="border border-dashed border-[--color-border] rounded-xl p-10 text-center text-sm text-neutral-500">
        No engagement data yet. Once the pipeline captures marketing
        disclosures, firms will aggregate here automatically.
      </div>
    );
  }

  return (
    <div className="border border-[--color-border] rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[--color-muted] text-xs uppercase tracking-wider text-neutral-500">
            <tr>
              <Th>Firm</Th>
              <Th className="text-right">Issuers</Th>
              <Th className="text-right">Engagements</Th>
              <Th className="text-right">Active</Th>
              <Th className="text-right">Total disclosed</Th>
              <Th className="text-right hidden md:table-cell">First seen</Th>
              <Th className="text-right hidden md:table-cell">Last seen</Th>
            </tr>
          </thead>
          <tbody>
            {aggregates.map((row) => {
              const isSelected = row.firm_normalized === selectedFirm;
              return (
                <tr
                  key={row.firm_normalized}
                  className={
                    "border-t border-[--color-border] transition-colors " +
                    (isSelected
                      ? "bg-[--color-accent]/10"
                      : "hover:bg-[--color-muted]/40")
                  }
                >
                  <Td>
                    <Link
                      href={`/admin/promo-firms?firm=${encodeURIComponent(row.firm_normalized)}`}
                      className="flex flex-col group"
                    >
                      <span className="text-neutral-100 group-hover:text-[--color-accent] transition-colors">
                        {row.firm_name_sample}
                      </span>
                      <span className="text-xs font-mono text-neutral-500">
                        {row.firm_normalized}
                      </span>
                    </Link>
                  </Td>
                  <Td className="text-right font-mono tabular-nums">
                    {row.issuer_count}
                  </Td>
                  <Td className="text-right font-mono tabular-nums">
                    {row.engagement_count}
                  </Td>
                  <Td className="text-right font-mono tabular-nums">
                    {row.active_engagement_count > 0 ? (
                      <span className="text-amber-300">
                        {row.active_engagement_count}
                      </span>
                    ) : (
                      <span className="text-neutral-600">0</span>
                    )}
                  </Td>
                  <Td className="text-right font-mono tabular-nums text-neutral-300">
                    {formatPromoSpend(row.total_spend_cad)}
                  </Td>
                  <Td className="text-right text-neutral-500 font-mono text-xs whitespace-nowrap hidden md:table-cell">
                    {row.first_engagement_on ?? "—"}
                  </Td>
                  <Td className="text-right text-neutral-500 font-mono text-xs whitespace-nowrap hidden md:table-cell">
                    {row.last_engagement_on ?? "—"}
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

function IssuersTable({
  firm,
  issuers,
}: {
  firm: string;
  issuers: Awaited<ReturnType<typeof getFirmIssuers>>;
}) {
  if (issuers.length === 0) {
    return (
      <div className="border border-dashed border-[--color-border] rounded-xl p-6 text-center text-sm text-neutral-500">
        No issuers found for <span className="font-mono">{firm}</span>.
      </div>
    );
  }
  return (
    <div className="border border-[--color-border] rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[--color-muted] text-xs uppercase tracking-wider text-neutral-500">
            <tr>
              <Th>Issuer</Th>
              <Th className="text-right">Engagements</Th>
              <Th className="text-right">Active</Th>
              <Th className="text-right">Most recent</Th>
            </tr>
          </thead>
          <tbody>
            {issuers.map((row) => (
              <tr
                key={row.company_id}
                className="border-t border-[--color-border] hover:bg-[--color-muted]/40 transition-colors"
              >
                <Td>
                  <Link
                    href={`/company/${row.company_exchange.toLowerCase()}/${row.company_ticker}`}
                    className="flex flex-col group"
                  >
                    <span className="text-neutral-100 group-hover:text-[--color-accent] transition-colors">
                      {row.company_name}
                    </span>
                    <span className="text-xs font-mono text-neutral-500">
                      {formatExchange(row.company_exchange)}:
                      {row.company_ticker}
                    </span>
                  </Link>
                </Td>
                <Td className="text-right font-mono tabular-nums">
                  {row.engagement_count}
                </Td>
                <Td className="text-right font-mono tabular-nums">
                  {row.active_engagement_count > 0 ? (
                    <span className="text-amber-300">
                      {row.active_engagement_count}
                    </span>
                  ) : (
                    <span className="text-neutral-600">0</span>
                  )}
                </Td>
                <Td className="text-right font-mono text-xs text-neutral-500 whitespace-nowrap">
                  {row.most_recent_engagement_on ?? "—"}
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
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
  return (
    <th className={`px-3 py-2.5 text-left font-medium ${className}`}>
      {children}
    </th>
  );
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
