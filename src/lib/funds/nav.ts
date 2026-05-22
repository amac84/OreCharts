import type { SupabaseClient } from "@supabase/supabase-js";
import YahooFinance from "yahoo-finance2";
import { getActiveFunds, isoDate, type FundRow } from "@/lib/funds/engine-shared";
import {
  computeFundCash,
  getCompaniesByIds,
  getFundTradeLog,
  reduceTradeLog,
} from "@/lib/funds/positions";
import { getBarOnOrBefore } from "@/lib/funds/price-cache";

// Daily NAV snapshotter.
//
// For every active fund: compute cash + holdings_value at today's closing
// prices and write a row into fund_nav_history. Benchmark closes (GDXJ,
// XAU) are fetched once per run and shared across funds.
//
// The snapshot is append-only: if today's row already exists we skip (the
// block_update_delete trigger would reject the write anyway). That makes
// the job idempotent — safe to re-run.

let clientPromise: Promise<InstanceType<typeof YahooFinance>> | null = null;

function getYahoo(): Promise<InstanceType<typeof YahooFinance>> {
  if (!clientPromise) {
    clientPromise = Promise.resolve(
      new YahooFinance({ suppressNotices: ["yahooSurvey", "ripHistorical"] }),
    );
  }
  return clientPromise;
}

export interface NavSummary {
  processedAt: string;
  date: string;
  benchmarks: { gdxj: number | null; xau: number | null };
  funds: FundNavSummary[];
}

export interface FundNavSummary {
  fundSlug: string;
  fundId: string;
  cashCad: number;
  holdingsValueCad: number;
  totalNavCad: number;
  skipped: boolean;
  errors: string[];
}

export async function runNavJob(args: {
  client: SupabaseClient;
  asOf?: Date;
}): Promise<NavSummary> {
  const { client } = args;
  const asOf = args.asOf ?? new Date();
  const today = isoDate(asOf);

  const benchmarks = await fetchBenchmarkLevels(today);
  const funds = await getActiveFunds(client);

  const summaries: FundNavSummary[] = [];
  for (const f of funds) {
    summaries.push(await snapshotFund({ client, fund: f, today, benchmarks }));
  }

  return {
    processedAt: asOf.toISOString(),
    date: today,
    benchmarks,
    funds: summaries,
  };
}

async function snapshotFund(args: {
  client: SupabaseClient;
  fund: FundRow;
  today: string;
  benchmarks: { gdxj: number | null; xau: number | null };
}): Promise<FundNavSummary> {
  const { client, fund, today, benchmarks } = args;
  const summary: FundNavSummary = {
    fundSlug: fund.slug,
    fundId: fund.id,
    cashCad: 0,
    holdingsValueCad: 0,
    totalNavCad: 0,
    skipped: false,
    errors: [],
  };

  // Skip if a snapshot already exists for today.
  const { data: existing } = await client
    .from("fund_nav_history")
    .select("date")
    .eq("fund_id", fund.id)
    .eq("date", today)
    .maybeSingle();
  if (existing) {
    summary.skipped = true;
    return summary;
  }

  try {
    const trades = await getFundTradeLog(client, fund.id);
    const cash = computeFundCash(fund.starting_nav_cad, trades);
    const reduced = reduceTradeLog(trades);

    let holdings = 0;
    if (reduced.open.length > 0) {
      const companies = await getCompaniesByIds(
        client,
        reduced.open.map((p) => p.companyId),
      );
      for (const pos of reduced.open) {
        const company = companies.get(pos.companyId);
        if (!company) continue;
        const bar = await getBarOnOrBefore({
          client,
          request: {
            companyId: pos.companyId,
            ticker: company.ticker,
            exchange: company.exchange,
          },
          date: today,
        });
        const markPrice =
          bar?.close ?? bar?.open ?? pos.entryPrice;
        holdings += pos.sharesRemaining * markPrice;
      }
    }

    const cashRounded = round2(cash);
    const holdingsRounded = round2(holdings);
    const navRounded = round2(cashRounded + holdingsRounded);

    summary.cashCad = cashRounded;
    summary.holdingsValueCad = holdingsRounded;
    summary.totalNavCad = navRounded;

    const { error } = await client.from("fund_nav_history").insert({
      fund_id: fund.id,
      date: today,
      cash_cad: cashRounded,
      holdings_value_cad: holdingsRounded,
      total_nav_cad: navRounded,
      benchmark_gdxj: benchmarks.gdxj,
      benchmark_xau: benchmarks.xau,
    });
    if (error) summary.errors.push(`nav insert: ${error.message}`);
  } catch (err) {
    summary.errors.push(errMsg(err));
  }

  return summary;
}

// ---------------------------------------------------------------------------
// Benchmarks
// ---------------------------------------------------------------------------

async function fetchBenchmarkLevels(today: string): Promise<{
  gdxj: number | null;
  xau: number | null;
}> {
  const [gdxj, xau] = await Promise.all([
    fetchLatestClose("GDXJ", today),
    fetchLatestClose("^XAU", today),
  ]);
  return { gdxj, xau };
}

async function fetchLatestClose(
  symbol: string,
  today: string,
): Promise<number | null> {
  try {
    const client = await getYahoo();
    const quote = (await client.quote(symbol)) as { regularMarketPrice?: number };
    if (typeof quote?.regularMarketPrice === "number") {
      return round4(quote.regularMarketPrice);
    }
  } catch (err) {
    console.warn(`benchmark quote failed for ${symbol}:`, errMsg(err));
  }

  // Fallback: pull a week of history and take the last close.
  try {
    const end = new Date(`${today}T23:59:59Z`);
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - 7);
    const client = await getYahoo();
    const chart = await client.chart(symbol, {
      period1: start,
      period2: end,
      interval: "1d",
      return: "array",
    });
    type Q = { close: number | null };
    const quotes = (chart as unknown as { quotes?: Q[] }).quotes ?? [];
    const withClose = quotes.filter((q) => typeof q.close === "number");
    const last = withClose[withClose.length - 1];
    return last?.close != null ? round4(last.close) : null;
  } catch (err) {
    console.warn(`benchmark history failed for ${symbol}:`, errMsg(err));
    return null;
  }
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
