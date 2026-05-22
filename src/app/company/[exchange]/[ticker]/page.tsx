import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  getCompany,
  getCompanyDrillResults,
  refreshCompanyMarketCap,
  urlToExchange,
  exchangeToUrl,
} from "@/lib/companies";
import {
  CHART_RANGES,
  DEFAULT_CHART_RANGE,
  fetchStockData,
  type ChartRange,
} from "@/lib/stock-data";
import { formatExchange, formatInterceptSummary } from "@/lib/format";
import { StockChart } from "@/components/StockChart";
import { ChartRangeTabs } from "@/components/ChartRangeTabs";
import { CompanyPageHeader } from "@/components/CompanyPageHeader";
import { CompanyPromoPanel } from "@/components/CompanyPromoPanel";
import { DrillResultsList } from "@/components/DrillResultsList";
import { getOptionalUserId } from "@/lib/auth";
import { isCompanyWatched } from "@/lib/watchlist";
import {
  getCompanyEngagementHistory,
  getCompanyPromoExposure,
} from "@/lib/promo";

export const dynamic = "force-dynamic";
// Stock data is fetched on every request; give the page room to breathe
// when Yahoo is slow.
export const revalidate = 0;

interface PageProps {
  params: Promise<{ exchange: string; ticker: string }>;
  searchParams: Promise<{ range?: string }>;
}

function parseRange(raw: string | undefined): ChartRange {
  return CHART_RANGES.find((r) => r === raw) ?? DEFAULT_CHART_RANGE;
}

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { exchange: exParam, ticker: tkParam } = await params;
  const exchange = urlToExchange(exParam);
  if (!exchange) return {};
  const company = await getCompany(tkParam, exchange);
  if (!company) return {};
  return {
    title: `${company.name} (${formatExchange(exchange)}:${company.ticker}) — OreCharts`,
    description: `Drill result history and stock chart for ${company.name}, a ${formatExchange(exchange)}-listed junior mining issuer.`,
  };
}

export default async function CompanyProfilePage({
  params,
  searchParams,
}: PageProps) {
  const [{ exchange: exParam, ticker: tkParam }, { range: rangeParam }] =
    await Promise.all([params, searchParams]);

  const exchange = urlToExchange(exParam);
  if (!exchange) notFound();

  const company = await getCompany(tkParam, exchange);
  if (!company) notFound();

  const range = parseRange(rangeParam);
  const userId = await getOptionalUserId();

  // Fetch stock data, drill results, promo exposure, and (if signed in)
  // watchlist status in parallel.
  const [stock, drillRows, watched, promoExposure, promoEngagements] =
    await Promise.all([
      fetchStockData({ ticker: company.ticker, exchange, range }),
      getCompanyDrillResults(company.id),
      userId ? isCompanyWatched(userId, company.id) : Promise.resolve(false),
      getCompanyPromoExposure(company.id),
      getCompanyEngagementHistory(company.id),
    ]);

  // Opportunistically refresh market cap if Yahoo gave us one and it
  // materially differs from what's cached. Fire-and-forget.
  if (stock?.snapshot.marketCap && stock.snapshot.currencyIsCAD) {
    void refreshCompanyMarketCap({
      companyId: company.id,
      marketCapCad: stock.snapshot.marketCap,
    });
  }

  const events = drillRows.map((r) => ({
    date: r.intercept_published_at.slice(0, 10),
    label: formatInterceptSummary({
      grade: r.grade,
      gradeUnit: r.grade_unit,
      commodity: r.commodity,
      widthMeters: r.width_m,
      fromMeters: r.from_m,
      toMeters: r.to_m,
    }),
    oreScore: r.ore_score,
  }));

  const chartPoints =
    stock?.candles.map((c) => ({
      date: c.date,
      close: c.close,
      volume: c.volume,
    })) ?? [];

  const releaseCount = new Set(drillRows.map((r) => r.press_release_id)).size;
  const basePath = `/company/${exchangeToUrl(exchange)}/${company.ticker}`;

  // If Yahoo returned a non-CAD currency (rare, usually means the company is
  // dually listed), we prefer showing Yahoo's currency for price display but
  // still note that market cap is in the reporting currency.
  const currency = stock?.snapshot.currency ?? null;
  const lastPrice = stock?.snapshot.lastPrice ?? null;
  const liveMarketCap = stock?.snapshot.currencyIsCAD
    ? stock?.snapshot.marketCap ?? null
    : null;

  return (
    <div className="space-y-6">
      <CompanyPageHeader
        company={company}
        currency={currency}
        lastPrice={lastPrice}
        liveMarketCap={liveMarketCap}
        interceptCount={releaseCount}
        signedIn={userId != null}
        watched={watched}
      />

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-neutral-300 uppercase tracking-wider">
            Price history
          </h2>
          <ChartRangeTabs active={range} basePath={basePath} />
        </div>
        <StockChart
          points={chartPoints}
          events={events}
          currency={currency}
        />
        {!stock && (
          <p className="text-xs text-neutral-500">
            Yahoo Finance didn&apos;t return chart data for{" "}
            <span className="font-mono">
              {formatExchange(exchange)}:{company.ticker}
            </span>
            . This sometimes happens for thinly traded tickers.
          </p>
        )}
      </section>

      <CompanyPromoPanel
        exposure={promoExposure}
        engagements={promoEngagements}
      />

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-neutral-300 uppercase tracking-wider">
          Drill result history
        </h2>
        <DrillResultsList rows={drillRows} />
      </section>

      {company.description && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-neutral-300 uppercase tracking-wider">
            About
          </h2>
          <p className="text-sm text-neutral-400 leading-relaxed max-w-3xl">
            {company.description}
          </p>
        </section>
      )}

    </div>
  );
}
