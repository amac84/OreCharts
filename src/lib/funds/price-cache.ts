import type { SupabaseClient } from "@supabase/supabase-js";
import YahooFinance from "yahoo-finance2";
import { toYahooSymbol } from "@/lib/stock-data";
import type { ExchangeCode } from "@/lib/pipeline/types";

// Fund price cache.
//
// Every time the fund machinery needs OHLCV data we route it through this
// module. It reads from the local stock_prices table first and falls back
// to Yahoo, writing every Yahoo fetch back into stock_prices so the local
// dataset grows over time. That matters because:
//
//   * Backfill needs historical opens — Yahoo has them, we want them
//     persisted for reproducibility.
//   * The exit engine needs daily closes; fetching a month per ticker on
//     every cron run is slow + fragile.
//   * Public fund pages can eventually read from the local dataset without
//     a live Yahoo dependency.

let clientPromise: Promise<InstanceType<typeof YahooFinance>> | null = null;

function getClient(): Promise<InstanceType<typeof YahooFinance>> {
  if (!clientPromise) {
    clientPromise = Promise.resolve(
      new YahooFinance({ suppressNotices: ["yahooSurvey", "ripHistorical"] }),
    );
  }
  return clientPromise;
}

export interface DailyBar {
  date: string; // YYYY-MM-DD
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
}

export interface PriceRequest {
  companyId: string;
  ticker: string;
  exchange: ExchangeCode;
}

// ---------------------------------------------------------------------------
// Historical bars for a ticker between two dates
// ---------------------------------------------------------------------------

export async function getHistory(args: {
  client: SupabaseClient;
  request: PriceRequest;
  from: string; // YYYY-MM-DD inclusive
  to: string;   // YYYY-MM-DD inclusive
}): Promise<DailyBar[]> {
  const { client, request, from, to } = args;

  const cached = await readCached(client, request.companyId, from, to);
  // Any time we don't have continuous coverage, re-fetch Yahoo. We can't
  // tell weekends / holidays from genuine gaps without a trading calendar,
  // so a simple "did we cover the date range" check is good enough and
  // harmless: stock_prices upsert is idempotent.
  const needsFetch = cached.length === 0 || !spans(cached, from, to);
  if (!needsFetch) return cached;

  const fresh = await fetchFromYahoo(request.ticker, request.exchange, from, to);
  if (fresh.length > 0) {
    await upsertBars(client, request.companyId, fresh);
  }
  return fresh.length > cached.length ? fresh : cached;
}

// ---------------------------------------------------------------------------
// Most recent bar on or before a date
// ---------------------------------------------------------------------------

export async function getBarOnOrBefore(args: {
  client: SupabaseClient;
  request: PriceRequest;
  date: string;
}): Promise<DailyBar | null> {
  const { client, request, date } = args;

  const { data, error } = await client
    .from("stock_prices")
    .select("date, open, high, low, close, volume")
    .eq("company_id", request.companyId)
    .lte("date", date)
    .order("date", { ascending: false })
    .limit(1);
  if (error) {
    console.warn("getBarOnOrBefore cache read failed", error);
  }
  const cached = (data ?? [])[0];
  if (cached && cached.date === date) return toBar(cached);

  // Not in cache — pull a two-week window to be safe (weekends, holidays)
  // and upsert everything we find.
  const fromDate = new Date(`${date}T00:00:00Z`);
  fromDate.setUTCDate(fromDate.getUTCDate() - 14);
  const from = fromDate.toISOString().slice(0, 10);

  const fresh = await fetchFromYahoo(request.ticker, request.exchange, from, date);
  if (fresh.length === 0) return cached ? toBar(cached) : null;
  await upsertBars(client, request.companyId, fresh);

  // Pick the latest bar whose date <= the target.
  const eligible = fresh.filter((b) => b.date <= date);
  if (eligible.length === 0) return cached ? toBar(cached) : null;
  return eligible[eligible.length - 1];
}

// ---------------------------------------------------------------------------
// Next trading day bar strictly AFTER a date
// ---------------------------------------------------------------------------

export async function getBarAfter(args: {
  client: SupabaseClient;
  request: PriceRequest;
  afterDate: string;
}): Promise<DailyBar | null> {
  const { client, request, afterDate } = args;

  const { data, error } = await client
    .from("stock_prices")
    .select("date, open, high, low, close, volume")
    .eq("company_id", request.companyId)
    .gt("date", afterDate)
    .order("date", { ascending: true })
    .limit(1);
  if (error) {
    console.warn("getBarAfter cache read failed", error);
  }
  const cached = (data ?? [])[0];
  if (cached) return toBar(cached);

  // Cache miss. Fetch a forward 14-day window.
  const fromDate = new Date(`${afterDate}T00:00:00Z`);
  fromDate.setUTCDate(fromDate.getUTCDate() + 1);
  const from = fromDate.toISOString().slice(0, 10);
  const toDate = new Date(fromDate);
  toDate.setUTCDate(toDate.getUTCDate() + 14);
  const to = toDate.toISOString().slice(0, 10);

  const fresh = await fetchFromYahoo(request.ticker, request.exchange, from, to);
  if (fresh.length === 0) return null;
  await upsertBars(client, request.companyId, fresh);
  return fresh[0];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function readCached(
  client: SupabaseClient,
  companyId: string,
  from: string,
  to: string,
): Promise<DailyBar[]> {
  const { data, error } = await client
    .from("stock_prices")
    .select("date, open, high, low, close, volume")
    .eq("company_id", companyId)
    .gte("date", from)
    .lte("date", to)
    .order("date", { ascending: true });
  if (error) {
    console.warn("readCached failed", error);
    return [];
  }
  return (data ?? []).map((r) =>
    toBar(r as Record<string, unknown>),
  );
}

function spans(bars: DailyBar[], from: string, to: string): boolean {
  if (bars.length === 0) return false;
  return bars[0].date <= from && bars[bars.length - 1].date >= to;
}

async function fetchFromYahoo(
  ticker: string,
  exchange: ExchangeCode,
  from: string,
  to: string,
): Promise<DailyBar[]> {
  const symbol = toYahooSymbol(ticker, exchange);
  const period1 = new Date(`${from}T00:00:00Z`);
  const period2 = new Date(`${to}T23:59:59Z`);

  try {
    const client = await getClient();
    const result = await client.chart(symbol, {
      period1,
      period2,
      interval: "1d",
      return: "array",
    });
    type YahooQuote = {
      date: Date | string | number;
      open: number | null;
      high: number | null;
      low: number | null;
      close: number | null;
      volume: number | null;
    };
    const quotes = ((result as unknown as { quotes?: YahooQuote[] }).quotes ??
      []) as YahooQuote[];
    return quotes
      .filter((q) => q.date)
      .map((q) => ({
        date: toIsoDate(q.date),
        open: q.open,
        high: q.high,
        low: q.low,
        close: q.close,
        volume: q.volume,
      }));
  } catch (err) {
    console.warn(
      `price-cache yahoo fetch failed for ${symbol}:`,
      err instanceof Error ? err.message : String(err),
    );
    return [];
  }
}

async function upsertBars(
  client: SupabaseClient,
  companyId: string,
  bars: DailyBar[],
): Promise<void> {
  if (bars.length === 0) return;
  const rows = bars
    .filter((b) => b.date)
    .map((b) => ({
      company_id: companyId,
      date: b.date,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume,
    }));
  const { error } = await client
    .from("stock_prices")
    .upsert(rows, { onConflict: "company_id,date" });
  if (error) {
    console.warn("upsertBars failed", error);
  }
}

function toBar(row: Record<string, unknown>): DailyBar {
  return {
    date: typeof row.date === "string" ? row.date.slice(0, 10) : "",
    open: toNum(row.open),
    high: toNum(row.high),
    low: toNum(row.low),
    close: toNum(row.close),
    volume: typeof row.volume === "number" ? row.volume : Number(row.volume ?? 0) || null,
  };
}

function toNum(v: unknown): number | null {
  if (v == null) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function toIsoDate(value: unknown): string {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "string") return value.slice(0, 10);
  if (typeof value === "number") {
    return new Date(value * 1000).toISOString().slice(0, 10);
  }
  return "";
}
