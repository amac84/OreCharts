import YahooFinance from "yahoo-finance2";
import type { ExchangeCode } from "@/lib/pipeline/types";

// Stock data provider.
//
// Phase 4 uses Yahoo Finance because it's free and covers every Canadian
// exchange we care about (TSX / TSX-V / CSE). If/when budget justifies
// Polygon.io's paid Canada Stocks plan, swap the implementations inside
// this module — the rest of the app talks only to the exported functions.
//
// Yahoo symbol conventions for Canadian equities:
//   TSX   -> <TICKER>.TO
//   TSXV  -> <TICKER>.V
//   CSE   -> <TICKER>.CN
//
// yahoo-finance2 v3 requires explicit instantiation (the v2 default-exported
// singleton is gone). We keep one lazily-created client per Node process.
let clientPromise: Promise<InstanceType<typeof YahooFinance>> | null = null;

function getClient(): Promise<InstanceType<typeof YahooFinance>> {
  if (!clientPromise) {
    clientPromise = Promise.resolve(
      new YahooFinance({ suppressNotices: ["yahooSurvey", "ripHistorical"] }),
    );
  }
  return clientPromise;
}

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

export type ChartRange = "1m" | "3m" | "6m" | "1y" | "5y";
export const CHART_RANGES: ChartRange[] = ["1m", "3m", "6m", "1y", "5y"];
export const DEFAULT_CHART_RANGE: ChartRange = "1y";

export interface StockCandle {
  /** ISO date string (YYYY-MM-DD) for daily bars. */
  date: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
}

export interface StockSnapshot {
  symbol: string;
  currency: string | null;
  marketCap: number | null;
  sharesOutstanding: number | null;
  lastPrice: number | null;
  lastPriceAt: Date | null;
  currencyIsCAD: boolean;
}

export interface StockData {
  candles: StockCandle[];
  snapshot: StockSnapshot;
}

// -----------------------------------------------------------------------------
// Symbol mapping
// -----------------------------------------------------------------------------

export function toYahooSymbol(
  ticker: string,
  exchange: ExchangeCode,
): string {
  const t = ticker.trim().toUpperCase();
  switch (exchange) {
    case "TSX":
      return `${t}.TO`;
    case "TSXV":
      return `${t}.V`;
    case "CSE":
      return `${t}.CN`;
  }
}

// -----------------------------------------------------------------------------
// Range -> start date
// -----------------------------------------------------------------------------

function rangeStart(range: ChartRange, now: Date = new Date()): Date {
  const d = new Date(now);
  switch (range) {
    case "1m":
      d.setMonth(d.getMonth() - 1);
      return d;
    case "3m":
      d.setMonth(d.getMonth() - 3);
      return d;
    case "6m":
      d.setMonth(d.getMonth() - 6);
      return d;
    case "1y":
      d.setFullYear(d.getFullYear() - 1);
      return d;
    case "5y":
      d.setFullYear(d.getFullYear() - 5);
      return d;
  }
}

// -----------------------------------------------------------------------------
// Public: fetch chart candles + latest snapshot together
// -----------------------------------------------------------------------------

export interface QuoteSnapshot {
  ticker: string;
  exchange: ExchangeCode;
  symbol: string;
  price: number | null;
  currency: string | null;
}

/**
 * Fetch current mid/last prices for one or more tickers. Used when opening
 * a new mock portfolio position (needs today's price) and when rendering
 * portfolio P&L (needs live prices for every holding).
 *
 * Failures (delisted symbols, Yahoo hiccups) yield `price: null` for that
 * entry — callers should handle nulls rather than abort.
 */
export async function fetchQuotes(
  pairs: Array<{ ticker: string; exchange: ExchangeCode }>,
): Promise<QuoteSnapshot[]> {
  if (pairs.length === 0) return [];
  const symbols = pairs.map((p) => toYahooSymbol(p.ticker, p.exchange));

  let quotes: Array<Record<string, unknown>> = [];
  try {
    const client = await getClient();
    const result = await client.quote(symbols);
    quotes = (Array.isArray(result) ? result : [result]) as Array<
      Record<string, unknown>
    >;
  } catch (err) {
    console.warn("fetchQuotes failed:", errMsg(err));
  }

  const quoteBySymbol = new Map<string, Record<string, unknown>>();
  for (const q of quotes) {
    const sym = typeof q.symbol === "string" ? q.symbol : null;
    if (sym) quoteBySymbol.set(sym, q);
  }

  return pairs.map((p) => {
    const symbol = toYahooSymbol(p.ticker, p.exchange);
    const q = quoteBySymbol.get(symbol);
    const price =
      (q?.regularMarketPrice as number | undefined) ??
      (q?.ask as number | undefined) ??
      (q?.bid as number | undefined) ??
      null;
    const currency = (q?.currency as string | undefined) ?? null;
    return {
      ticker: p.ticker,
      exchange: p.exchange,
      symbol,
      price: typeof price === "number" && Number.isFinite(price) ? price : null,
      currency,
    };
  });
}

export async function fetchStockData(args: {
  ticker: string;
  exchange: ExchangeCode;
  range: ChartRange;
}): Promise<StockData | null> {
  const symbol = toYahooSymbol(args.ticker, args.exchange);
  const period1 = rangeStart(args.range);

  try {
    const [chartResult, summary] = await Promise.all([
      fetchChartSafe(symbol, period1),
      fetchQuoteSummarySafe(symbol),
    ]);

    if (!chartResult) return null;

    type YahooQuote = {
      date: Date | string | number;
      open: number | null;
      high: number | null;
      low: number | null;
      close: number | null;
      volume: number | null;
    };
    const quotes = (chartResult.quotes ?? []) as unknown as YahooQuote[];
    const candles: StockCandle[] = quotes
      .filter((q) => q.date && q.close != null)
      .map((q) => ({
        date: toIsoDate(q.date),
        open: q.open,
        high: q.high,
        low: q.low,
        close: q.close,
        volume: q.volume,
      }));

    if (candles.length === 0) return null;

    const priceModule = (summary as { price?: Record<string, unknown> } | null)
      ?.price;
    const summaryDetail = (
      summary as { summaryDetail?: Record<string, unknown> } | null
    )?.summaryDetail;

    const currency = (priceModule?.currency as string | undefined) ?? null;
    const marketCap =
      (priceModule?.marketCap as number | undefined) ??
      (summaryDetail?.marketCap as number | undefined) ??
      null;
    const lastPrice =
      (priceModule?.regularMarketPrice as number | undefined) ??
      candles[candles.length - 1]?.close ??
      null;
    const regularMarketTime = priceModule?.regularMarketTime;
    const lastPriceAt = parseYahooDate(regularMarketTime);

    return {
      candles,
      snapshot: {
        symbol,
        currency,
        marketCap,
        sharesOutstanding: null, // fetched separately on demand; not needed for chart UI
        lastPrice,
        lastPriceAt,
        currencyIsCAD: currency === "CAD",
      },
    };
  } catch (err) {
    // Yahoo occasionally returns 404 / empty for delisted or obscure TSXV
    // symbols. Don't crash the page — the caller renders a "no chart" state.
    console.warn(`fetchStockData failed for ${symbol}:`, errMsg(err));
    return null;
  }
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

function toIsoDate(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "string") return value.slice(0, 10);
  if (typeof value === "number") {
    return new Date(value * 1000).toISOString().slice(0, 10);
  }
  return "";
}

function parseYahooDate(value: unknown): Date | null {
  if (value instanceof Date) return value;
  if (typeof value === "number") return new Date(value * 1000);
  if (typeof value === "string") {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function errMsg(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

// yahoo-finance2's typed overloads interact poorly with Promise.all tuple
// inference, so both chart and quoteSummary are wrapped in narrow helpers.
// These also give us one consistent place to downgrade errors into nulls,
// keeping the company page resilient to delisted / obscure TSX-V tickers.
async function fetchChartSafe(
  symbol: string,
  period1: Date,
): Promise<{ quotes: unknown[] } | null> {
  try {
    const client = await getClient();
    const result = await client.chart(symbol, {
      period1,
      interval: "1d",
      return: "array",
    });
    return result as unknown as { quotes: unknown[] };
  } catch (err) {
    console.warn(`chart failed for ${symbol}:`, errMsg(err));
    return null;
  }
}

async function fetchQuoteSummarySafe(
  symbol: string,
): Promise<Record<string, unknown> | null> {
  try {
    const client = await getClient();
    const result = await client.quoteSummary(symbol, {
      modules: ["price", "summaryDetail"],
    });
    return result as unknown as Record<string, unknown>;
  } catch (err) {
    console.warn(`quoteSummary failed for ${symbol}:`, errMsg(err));
    return null;
  }
}
