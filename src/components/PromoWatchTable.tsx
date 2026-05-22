import Link from "next/link";
import { formatExchange, formatTimeAgo } from "@/lib/format";
import {
  formatEngagementScope,
  formatPaymentForm,
  formatPromoSpend,
  type PromoDisclosureRow,
} from "@/lib/promo";

export interface PromoWatchTableProps {
  rows: PromoDisclosureRow[];
}

export function PromoWatchTable({ rows }: PromoWatchTableProps) {
  if (rows.length === 0) {
    return <EmptyState />;
  }

  return (
    <div className="border border-[--color-border] rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[--color-muted] text-xs uppercase tracking-wider text-neutral-500">
            <tr>
              <Th>Issuer</Th>
              <Th>Firm engaged</Th>
              <Th>Scope</Th>
              <Th className="text-right">Value</Th>
              <Th className="text-right hidden md:table-cell">Term</Th>
              <Th className="hidden md:table-cell">Payment</Th>
              <Th className="text-right">Announced</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Row key={row.engagement_id} row={row} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Row({ row }: { row: PromoDisclosureRow }) {
  return (
    <tr className="border-t border-[--color-border] hover:bg-[--color-muted]/40 transition-colors">
      <Td>
        <Link
          href={`/company/${row.company_exchange.toLowerCase()}/${row.company_ticker}`}
          className="flex flex-col group min-w-0"
        >
          <span
            className="font-medium text-white truncate max-w-[14rem] group-hover:text-[--color-accent] transition-colors"
            title={row.company_name}
          >
            {row.company_name}
          </span>
          <span className="text-xs font-mono text-neutral-500">
            {formatExchange(row.company_exchange)}:{row.company_ticker}
          </span>
        </Link>
      </Td>
      <Td>
        <a
          href={row.release_url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex flex-col min-w-0 group"
          title={row.release_title}
        >
          <span className="text-neutral-100 group-hover:text-[--color-accent] transition-colors truncate max-w-[16rem]">
            {row.firm_name}
          </span>
          <span className="text-xs text-neutral-500 truncate max-w-[16rem]">
            {row.release_title}
            <span className="ml-1 text-neutral-600">↗</span>
          </span>
        </a>
      </Td>
      <Td>
        <ScopeBadge scope={row.scope} />
      </Td>
      <Td className="text-right font-mono tabular-nums text-neutral-200">
        {formatPromoSpend(row.total_value_cad)}
      </Td>
      <Td className="text-right font-mono tabular-nums text-neutral-400 hidden md:table-cell">
        {row.term_months != null ? `${row.term_months}mo` : "—"}
      </Td>
      <Td className="text-neutral-400 hidden md:table-cell">
        {formatPaymentForm(row.payment_form)}
      </Td>
      <Td className="text-right text-neutral-500 whitespace-nowrap">
        {formatTimeAgo(row.release_published_at)}
      </Td>
    </tr>
  );
}

function ScopeBadge({ scope }: { scope: PromoDisclosureRow["scope"] }) {
  const tone = scopeTone(scope);
  return (
    <span
      className={
        "inline-flex items-center px-1.5 py-0.5 rounded border text-[11px] font-mono " +
        tone
      }
    >
      {formatEngagementScope(scope)}
    </span>
  );
}

function scopeTone(scope: PromoDisclosureRow["scope"]): string {
  switch (scope) {
    case "ir":
      return "border-sky-500/40 bg-sky-500/10 text-sky-300";
    case "marketing":
      return "border-amber-500/40 bg-amber-500/10 text-amber-300";
    case "social_media":
      return "border-fuchsia-500/40 bg-fuchsia-500/10 text-fuchsia-300";
    case "newsletter":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-300";
    case "mixed":
      return "border-violet-500/40 bg-violet-500/10 text-violet-300";
    default:
      return "border-[--color-border] bg-[--color-muted] text-neutral-400";
  }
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

function EmptyState() {
  return (
    <div className="border border-dashed border-[--color-border] rounded-xl p-12 text-center text-neutral-500">
      <div className="text-base text-neutral-300 font-medium">
        No marketing or IR disclosures in this window.
      </div>
      <div className="mt-2 text-sm max-w-md mx-auto">
        Promo Watch only surfaces hard disclosures — TSXV / CSE filings where
        an issuer engaged a third-party IR or marketing firm. Quiet windows
        are normal.
      </div>
    </div>
  );
}
