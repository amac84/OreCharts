import Link from "next/link";
import {
  commodityLabel,
  commoditySymbol,
  formatExchange,
  formatMarketCap,
} from "@/lib/format";
import type { CompanyRecord } from "@/lib/companies";
import { WatchlistToggle } from "@/components/WatchlistToggle";

export interface CompanyPageHeaderProps {
  company: CompanyRecord;
  currency: string | null;
  lastPrice: number | null;
  /** Override market cap from live stock data (falls back to stored value). */
  liveMarketCap: number | null;
  interceptCount: number;
  /** Whether the viewer is signed in (null) or watching this company (true/false). */
  signedIn: boolean;
  watched: boolean;
}

export function CompanyPageHeader(props: CompanyPageHeaderProps) {
  const { company } = props;
  const marketCap = props.liveMarketCap ?? company.market_cap_cad;
  const commodities = [
    ...(company.primary_commodity ? [company.primary_commodity] : []),
    ...(company.commodities ?? []).filter(
      (c) => c.toLowerCase() !== company.primary_commodity?.toLowerCase(),
    ),
  ];

  return (
    <div className="flex flex-col gap-4 pb-5 border-b border-[--color-border]">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs text-neutral-500">
            <Link href="/" className="hover:text-neutral-300 transition-colors">
              Leaderboard
            </Link>
            <span>/</span>
            <span>{formatExchange(company.exchange)}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            {company.name}
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-neutral-400">
            <span className="font-mono">
              {formatExchange(company.exchange)}:{company.ticker}
            </span>
            {commodities.length > 0 && (
              <>
                <span className="text-neutral-700">·</span>
                <span className="flex flex-wrap gap-1.5">
                  {commodities.slice(0, 4).map((c) => (
                    <span
                      key={c}
                      className="inline-flex items-center px-1.5 py-0.5 rounded border border-[--color-border] text-[11px] font-mono text-neutral-300"
                      title={commodityLabel(c)}
                    >
                      {commoditySymbol(c)}
                    </span>
                  ))}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <WatchlistToggle
            companyId={company.id}
            initialWatched={props.watched}
            signedIn={props.signedIn}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat
          label="Last price"
          value={
            props.lastPrice != null
              ? formatPrice(props.lastPrice, props.currency)
              : "—"
          }
        />
        <Stat label="Market cap" value={formatMarketCap(marketCap)} />
        <Stat
          label="Drill releases"
          value={props.interceptCount.toString()}
        />
        <Stat label="Exchange" value={formatExchange(company.exchange)} />
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-[--color-border] bg-[--color-muted]/40 px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-neutral-500">
        {label}
      </div>
      <div className="mt-0.5 font-mono font-semibold text-neutral-100 tabular-nums text-sm">
        {value}
      </div>
    </div>
  );
}

function formatPrice(price: number, currency: string | null): string {
  const cur = currency ?? "CAD";
  try {
    return new Intl.NumberFormat("en-CA", {
      style: "currency",
      currency: cur,
      minimumFractionDigits: price < 1 ? 3 : 2,
      maximumFractionDigits: price < 1 ? 4 : 2,
    }).format(price);
  } catch {
    return `$${price.toFixed(2)}`;
  }
}
