/**
 * Backfill OreCharts house funds over a historical window.
 *
 * Walks the last N days (default 30) day-by-day:
 *   1. For each qualifying drill_intercept published on day D,
 *      inserts an executed open priced at the T+1 open from Yahoo.
 *   2. For every open position, evaluates exit rules against day D's
 *      OHLCV bar. Close-at-close sells are written as executed on D;
 *      close-at-next-open sells are written as executed on D+1 using
 *      D+1's open price (looked up immediately for the simulation).
 *   3. Writes a fund_nav_history snapshot for day D if one doesn't
 *      already exist.
 *
 * All backfilled trades have note = 'backfill' so the UI can label them.
 *
 * Usage:
 *   npm run funds:backfill
 * Optional env:
 *   BACKFILL_DAYS=60
 */

import { randomUUID } from "node:crypto";
import { createSupabaseServiceRoleClient } from "../src/lib/supabase/service";
import {
  loadAllFundsWithRules,
  isoDate,
  daysBetween,
  type FundRulesRow,
} from "../src/lib/funds/engine-shared";
import {
  ENTRY_RULE_ID,
  evaluateEntry,
  evaluateExits,
  type PositionState,
} from "../src/lib/funds/rules";
import { getHistory, getBarAfter, getBarOnOrBefore } from "../src/lib/funds/price-cache";
import type { SupabaseClient } from "@supabase/supabase-js";

const DEFAULT_DAYS = 30;

interface SimulatedPosition {
  fundId: string;
  companyId: string;
  tradeGroupId: string;
  ticker: string;
  exchange: "TSX" | "TSXV" | "CSE";
  drillInterceptId: string;
  entryDate: string;
  entryPrice: number;
  originalShares: number;
  sharesRemaining: number;
  tiersTaken: string[];
  peakPriceSinceEntry: number;
}

async function main(): Promise<void> {
  const client = createSupabaseServiceRoleClient();
  const days = Number(process.env.BACKFILL_DAYS ?? DEFAULT_DAYS);

  const now = new Date();
  const start = new Date(now);
  start.setUTCDate(start.getUTCDate() - days);

  console.log(
    `Backfilling ${days} days from ${isoDate(start)} to ${isoDate(now)}.`,
  );

  const rulesRows = await loadAllFundsWithRules(client);
  console.log(
    `Loaded ${rulesRows.length} active funds:`,
    rulesRows.map((r) => `${r.fund.slug}(v${r.version})`).join(", "),
  );

  // Simulated state per fund, indexed by fundId.
  const state = new Map<string, { positions: SimulatedPosition[] }>();
  for (const rr of rulesRows) state.set(rr.fund.id, { positions: [] });

  // Iterate day-by-day.
  for (let d = new Date(start); d <= now; d.setUTCDate(d.getUTCDate() + 1)) {
    const day = isoDate(d);
    await processDay({ client, rulesRows, day, state });
  }

  console.log("Backfill complete.");
}

async function processDay(args: {
  client: SupabaseClient;
  rulesRows: FundRulesRow[];
  day: string;
  state: Map<string, { positions: SimulatedPosition[] }>;
}): Promise<void> {
  const { client, rulesRows, day, state } = args;

  // 1. Queue entries from intercepts published ON day D.
  for (const rr of rulesRows) {
    await queueEntries({ client, rulesRow: rr, day, state });
  }

  // 2. Evaluate exits against day D's bar.
  for (const rr of rulesRows) {
    await evaluateExitsForDay({ client, rulesRow: rr, day, state });
  }

  // 3. Snapshot NAV.
  for (const rr of rulesRows) {
    await snapshotNavForDay({ client, rulesRow: rr, day, state });
  }
}

// ---------------------------------------------------------------------------
// Entries
// ---------------------------------------------------------------------------

async function queueEntries(args: {
  client: SupabaseClient;
  rulesRow: FundRulesRow;
  day: string;
  state: Map<string, { positions: SimulatedPosition[] }>;
}): Promise<void> {
  const { client, rulesRow, day, state } = args;
  const entry = rulesRow.rules.entry;
  const fundState = state.get(rulesRow.fund.id)!;

  // Fetch intercepts published on this day that meet baseline score.
  const { data } = await client
    .from("leaderboard_intercepts")
    .select(
      "intercept_id, company_id, ore_score, confidence, needs_review, commodity, under_active_promotion, company_ticker, company_exchange, company_market_cap_cad, intercept_published_at",
    )
    .gte("intercept_published_at", `${day}T00:00:00Z`)
    .lt("intercept_published_at", nextDay(day) + "T00:00:00Z")
    .gte("ore_score", entry.ore_score_min)
    .order("ore_score", { ascending: false });

  type RawCandidate = {
    intercept_id: string;
    company_id: string;
    ore_score: number | string;
    confidence: number | string;
    needs_review: boolean;
    commodity: string;
    under_active_promotion: boolean;
    company_ticker: string;
    company_exchange: "TSX" | "TSXV" | "CSE";
    company_market_cap_cad: number | string | null;
    intercept_published_at: string;
  };
  const candidates = (data ?? []) as unknown as RawCandidate[];

  for (const raw of candidates) {
    const interceptId = raw.intercept_id;
    const companyId = raw.company_id;
    const companyTicker = raw.company_ticker;
    const companyExchange = raw.company_exchange;

    // Skip if we've already backfilled this intercept for this fund.
    const { data: existing } = await client
      .from("fund_trades")
      .select("id")
      .eq("fund_id", rulesRow.fund.id)
      .eq("drill_intercept_id", interceptId)
      .maybeSingle();
    if (existing) continue;

    // Skip if company already has an open simulated position.
    if (fundState.positions.some((p) => p.companyId === companyId)) continue;

    // Resolve T+1 open price from Yahoo cache.
    const bar = await getBarAfter({
      client,
      request: {
        companyId,
        ticker: companyTicker,
        exchange: companyExchange,
      },
      afterDate: day,
    });
    if (!bar || bar.open == null || bar.open <= 0) continue;

    // Pre-gate: recent trade activity within N days prior to `day`.
    const hasRecent = await hasRecentTradeAsOf({
      client,
      companyId,
      ticker: companyTicker,
      exchange: companyExchange,
      day,
      withinDays: entry.require_recent_trade_days,
    });

    const lastBuyAt = findLastSimulatedBuy(fundState.positions, companyId);
    const daysSinceLastBuy =
      lastBuyAt == null ? null : daysBetween(day, lastBuyAt);

    const decision = evaluateEntry(entry, {
      drillInterceptId: interceptId,
      oreScore: Number(raw.ore_score),
      confidence: Number(raw.confidence),
      needsReview: Boolean(raw.needs_review),
      commodity: raw.commodity,
      companyId,
      marketCapCad:
        raw.company_market_cap_cad == null
          ? null
          : Number(raw.company_market_cap_cad),
      underActivePromotion: Boolean(raw.under_active_promotion),
      hasRecentTrade: hasRecent,
      openPositionsCount: fundState.positions.length,
      daysSinceLastBuyForCompany: daysSinceLastBuy,
    });
    if (!decision.accept) continue;

    const shares = round4(entry.position_size_cad / bar.open);
    if (shares <= 0) continue;
    const executedOn = bar.date;
    const price = bar.open;
    const notional = round2(shares * price);
    const tradeGroupId = randomUUID();

    const queuedAt = new Date(`${day}T14:15:00Z`).toISOString();

    const { error } = await client.from("fund_trades").insert({
      id: tradeGroupId,
      fund_id: rulesRow.fund.id,
      company_id: companyId,
      action: "open",
      status: "executed",
      trade_group_id: tradeGroupId,
      drill_intercept_id: interceptId,
      rule_version: rulesRow.version,
      entry_rule_id: ENTRY_RULE_ID,
      exit_rule_id: null,
      shares,
      price,
      notional_cad: notional,
      queued_at: queuedAt,
      executed_on: executedOn,
      note: "backfill",
    });
    if (error) {
      console.error(`[${day}] entry insert failed for ${companyTicker}:`, error.message);
      continue;
    }

    fundState.positions.push({
      fundId: rulesRow.fund.id,
      companyId,
      tradeGroupId,
      ticker: companyTicker,
      exchange: companyExchange,
      drillInterceptId: interceptId,
      entryDate: executedOn,
      entryPrice: price,
      originalShares: shares,
      sharesRemaining: shares,
      tiersTaken: [],
      peakPriceSinceEntry: price,
    });
    console.log(
      `[${day}] ${rulesRow.fund.slug} BUY ${companyTicker} @ ${price.toFixed(3)} (${shares} sh)`,
    );
  }
}

// ---------------------------------------------------------------------------
// Exits
// ---------------------------------------------------------------------------

async function evaluateExitsForDay(args: {
  client: SupabaseClient;
  rulesRow: FundRulesRow;
  day: string;
  state: Map<string, { positions: SimulatedPosition[] }>;
}): Promise<void> {
  const { client, rulesRow, day, state } = args;
  const fundState = state.get(rulesRow.fund.id)!;
  const survivors: SimulatedPosition[] = [];

  for (const pos of fundState.positions) {
    // Pull bars from entry -> day (inclusive) so we can track the peak.
    const bars = await getHistory({
      client,
      request: {
        companyId: pos.companyId,
        ticker: pos.ticker,
        exchange: pos.exchange,
      },
      from: pos.entryDate,
      to: day,
    });
    if (bars.length === 0) {
      survivors.push(pos);
      continue;
    }
    const todayBar = bars.find((b) => b.date === day);
    if (!todayBar) {
      // Non-trading day (weekend/holiday). Update peak from whatever bars
      // exist on or before today.
      pos.peakPriceSinceEntry = Math.max(
        pos.peakPriceSinceEntry,
        ...bars.map((b) => b.high ?? b.close ?? 0),
      );
      survivors.push(pos);
      continue;
    }
    // Update peak using day's high.
    pos.peakPriceSinceEntry = Math.max(
      pos.peakPriceSinceEntry,
      todayBar.high ?? todayBar.close ?? pos.entryPrice,
    );

    const currentPrice =
      todayBar.close ?? todayBar.open ?? pos.entryPrice;

    const daysSinceCatalyst = await daysSinceLastOreScore({
      client,
      companyId: pos.companyId,
      day,
      threshold: 50,
    });

    const posState: PositionState = {
      entryPrice: pos.entryPrice,
      currentPrice,
      peakPriceSinceEntry: pos.peakPriceSinceEntry,
      holdingDays: daysBetween(day, pos.entryDate),
      sharesRemaining: pos.sharesRemaining,
      originalShares: pos.originalShares,
      tiersTaken: pos.tiersTaken,
      daysSinceLastOreScoreAbove: daysSinceCatalyst,
      oreScoreThresholdForCatalyst: 50,
    };

    const fire = evaluateExits(rulesRow.rules.exits, posState);
    if (!fire) {
      survivors.push(pos);
      continue;
    }

    // Resolve fill price + date based on execute_at.
    let fillDate = day;
    let fillPrice = currentPrice;
    if (fire.executeAt === "next_open") {
      const next = await getBarAfter({
        client,
        request: {
          companyId: pos.companyId,
          ticker: pos.ticker,
          exchange: pos.exchange,
        },
        afterDate: day,
      });
      if (!next || next.open == null || next.open <= 0) {
        // Couldn't resolve next day; keep position and try tomorrow.
        survivors.push(pos);
        continue;
      }
      fillDate = next.date;
      fillPrice = next.open;
    }

    const shares = Math.min(round4(fire.sharesToSell), pos.sharesRemaining);
    const notional = round2(shares * fillPrice);
    const queuedAt = new Date(`${day}T21:00:00Z`).toISOString();

    const { error } = await client.from("fund_trades").insert({
      id: randomUUID(),
      fund_id: rulesRow.fund.id,
      company_id: pos.companyId,
      action: "close",
      status: "executed",
      trade_group_id: pos.tradeGroupId,
      drill_intercept_id: null,
      rule_version: rulesRow.version,
      entry_rule_id: null,
      exit_rule_id: fire.ruleId,
      shares,
      price: fillPrice,
      notional_cad: notional,
      queued_at: queuedAt,
      executed_on: fillDate,
      note: "backfill",
    });
    if (error) {
      console.error(`[${day}] exit insert failed for ${pos.ticker}:`, error.message);
      survivors.push(pos);
      continue;
    }

    pos.sharesRemaining = round4(pos.sharesRemaining - shares);
    pos.tiersTaken = [...pos.tiersTaken, fire.ruleId];
    console.log(
      `[${day}] ${rulesRow.fund.slug} SELL ${pos.ticker} @ ${fillPrice.toFixed(3)} (${shares} sh, ${fire.ruleId})`,
    );
    if (pos.sharesRemaining > 0.0001) survivors.push(pos);
  }

  fundState.positions = survivors;
}

// ---------------------------------------------------------------------------
// NAV snapshot (simplified — no benchmark fetch in backfill)
// ---------------------------------------------------------------------------

async function snapshotNavForDay(args: {
  client: SupabaseClient;
  rulesRow: FundRulesRow;
  day: string;
  state: Map<string, { positions: SimulatedPosition[] }>;
}): Promise<void> {
  const { client, rulesRow, day, state } = args;
  const fundId = rulesRow.fund.id;
  const fundState = state.get(fundId)!;

  const { data: existing } = await client
    .from("fund_nav_history")
    .select("date")
    .eq("fund_id", fundId)
    .eq("date", day)
    .maybeSingle();
  if (existing) return;

  // Cash = starting - sum(open notionals) + sum(close notionals) as of day.
  const { data: trades } = await client
    .from("fund_trades")
    .select("action, notional_cad, executed_on")
    .eq("fund_id", fundId)
    .eq("status", "executed")
    .lte("executed_on", day);
  const rows = (trades ?? []) as Array<{
    action: "open" | "close";
    notional_cad: number | string | null;
    executed_on: string | null;
  }>;
  let cash = rulesRow.fund.starting_nav_cad;
  for (const r of rows) {
    if (r.notional_cad == null) continue;
    const n = Number(r.notional_cad);
    if (r.action === "open") cash -= n;
    else cash += n;
  }

  // Holdings = sum over still-open positions of sharesRemaining * day close.
  let holdings = 0;
  for (const pos of fundState.positions) {
    const bar = await getBarOnOrBefore({
      client,
      request: {
        companyId: pos.companyId,
        ticker: pos.ticker,
        exchange: pos.exchange,
      },
      date: day,
    });
    const mark = bar?.close ?? bar?.open ?? pos.entryPrice;
    holdings += pos.sharesRemaining * mark;
  }

  const total = cash + holdings;
  const { error } = await client.from("fund_nav_history").insert({
    fund_id: fundId,
    date: day,
    cash_cad: round2(cash),
    holdings_value_cad: round2(holdings),
    total_nav_cad: round2(total),
    benchmark_gdxj: null,
    benchmark_xau: null,
  });
  if (error) {
    console.warn(`[${day}] nav snapshot failed for ${rulesRow.fund.slug}:`, error.message);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function hasRecentTradeAsOf(args: {
  client: SupabaseClient;
  companyId: string;
  ticker: string;
  exchange: "TSX" | "TSXV" | "CSE";
  day: string;
  withinDays: number;
}): Promise<boolean> {
  if (args.withinDays <= 0) return true;
  const from = new Date(`${args.day}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - args.withinDays);
  const bars = await getHistory({
    client: args.client,
    request: {
      companyId: args.companyId,
      ticker: args.ticker,
      exchange: args.exchange,
    },
    from: from.toISOString().slice(0, 10),
    to: args.day,
  });
  return bars.some((b) => (b.volume ?? 0) > 0);
}

async function daysSinceLastOreScore(args: {
  client: SupabaseClient;
  companyId: string;
  day: string;
  threshold: number;
}): Promise<number | null> {
  const { client, companyId, day, threshold } = args;
  const from = new Date(`${day}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 120);
  const { data } = await client
    .from("drill_intercepts")
    .select("intercept_published_at")
    .eq("company_id", companyId)
    .gte("ore_score", threshold)
    .gte("intercept_published_at", from.toISOString())
    .lte("intercept_published_at", `${day}T23:59:59Z`)
    .order("intercept_published_at", { ascending: false })
    .limit(1);
  const row = (data ?? [])[0];
  if (!row) return null;
  return daysBetween(day, (row.intercept_published_at as string).slice(0, 10));
}

function findLastSimulatedBuy(
  positions: SimulatedPosition[],
  companyId: string,
): string | null {
  const p = positions.find((q) => q.companyId === companyId);
  return p?.entryDate ?? null;
}

function nextDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
