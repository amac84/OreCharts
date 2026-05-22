import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import {
  loadAllFundsWithRules,
  isoDate,
  daysBetween,
  type FundRulesRow,
} from "@/lib/funds/engine-shared";
import {
  ENTRY_RULE_ID,
  evaluateEntry,
  type EntryCandidate,
  type EntryReject,
} from "@/lib/funds/rules";
import {
  getFundTradeLog,
  reduceTradeLog,
  type TradeLogEntry,
} from "@/lib/funds/positions";
import type { ExchangeCode } from "@/lib/pipeline/types";

// Entry engine.
//
// Runs daily after the digest. For every active fund:
//   1. Loads the current rule version.
//   2. Fetches drill intercepts newer than the fund's last entry scan whose
//      ore_score meets the minimum threshold.
//   3. Resolves per-candidate context (market cap, recent trade activity,
//      re-entry cooldown, current open-position count).
//   4. Applies evaluateEntry().
//   5. For accepted candidates, inserts a pending_open fund_trades row
//      with shares derived from the configured position_size_cad and the
//      company's current market price (fetched fresh so the queued shares
//      match the notional target). Actual fill price is resolved at the
//      next market open by the execution engine.
//
// All writes go through the service role client.

const LOOKBACK_DAYS_FOR_CANDIDATES = 3;

export interface EntryEngineSummary {
  processedAt: string;
  funds: Array<FundEntryRunSummary>;
}

export interface FundEntryRunSummary {
  fundSlug: string;
  fundId: string;
  ruleVersion: number;
  candidates: number;
  queued: number;
  rejections: Partial<Record<EntryReject, number>>;
  errors: string[];
}

export async function runEntryEngine(args: {
  client: SupabaseClient;
  asOf?: Date;
  /** Optional override of the candidate lookback window. */
  lookbackDays?: number;
}): Promise<EntryEngineSummary> {
  const { client } = args;
  const asOf = args.asOf ?? new Date();
  const lookbackDays = args.lookbackDays ?? LOOKBACK_DAYS_FOR_CANDIDATES;

  const rulesRows = await loadAllFundsWithRules(client);
  const summaries: FundEntryRunSummary[] = [];

  for (const rr of rulesRows) {
    summaries.push(
      await runForFund({ client, rulesRow: rr, asOf, lookbackDays }),
    );
  }

  return {
    processedAt: asOf.toISOString(),
    funds: summaries,
  };
}

// ---------------------------------------------------------------------------
// Per-fund run
// ---------------------------------------------------------------------------

interface InterceptCandidate {
  intercept_id: string;
  company_id: string;
  ore_score: number;
  confidence: number;
  needs_review: boolean;
  commodity: string;
  intercept_published_at: string;
  under_active_promotion: boolean;
  company_ticker: string;
  company_exchange: ExchangeCode;
  company_market_cap_cad: number | null;
}

async function runForFund(args: {
  client: SupabaseClient;
  rulesRow: FundRulesRow;
  asOf: Date;
  lookbackDays: number;
}): Promise<FundEntryRunSummary> {
  const { client, rulesRow, asOf, lookbackDays } = args;
  const entry = rulesRow.rules.entry;

  const summary: FundEntryRunSummary = {
    fundSlug: rulesRow.fund.slug,
    fundId: rulesRow.fund.id,
    ruleVersion: rulesRow.version,
    candidates: 0,
    queued: 0,
    rejections: {},
    errors: [],
  };

  // Current fund state used for global gates (open positions, re-entry).
  let tradeLog: TradeLogEntry[];
  try {
    tradeLog = await getFundTradeLog(client, rulesRow.fund.id);
  } catch (err) {
    summary.errors.push(`getFundTradeLog: ${errMsg(err)}`);
    return summary;
  }
  const reduced = reduceTradeLog(tradeLog);
  let openPositionsCount = reduced.open.length;

  // Also check for pending_open rows — they should count toward the cap so
  // we don't queue over it within a single run.
  const pendingOpens = tradeLog.filter((t) => t.status === "pending_open");
  openPositionsCount += pendingOpens.length;

  const candidates = await fetchCandidateIntercepts(
    client,
    entry.ore_score_min,
    asOf,
    lookbackDays,
  );
  summary.candidates = candidates.length;

  for (const c of candidates) {
    // Commodity whitelist shortcut — saves a DB roundtrip.
    if (
      entry.commodity_whitelist !== null &&
      !entry.commodity_whitelist.includes(c.commodity.toLowerCase())
    ) {
      bumpReject(summary, "commodity_not_whitelisted");
      continue;
    }

    // Already have an open position or pending open for this company?
    const hasActive = [...reduced.open, ...openifyPending(pendingOpens)].some(
      (p) => p.companyId === c.company_id,
    );
    if (hasActive) {
      bumpReject(summary, "reentry_cooldown");
      continue;
    }

    // Re-entry cooldown: look at the most recent closed position or trade.
    const lastBuyAt = findLastBuyDate(tradeLog, c.company_id);
    const daysSinceLastBuy =
      lastBuyAt == null ? null : daysBetween(isoDate(asOf), lastBuyAt);

    // Recent-trade gate: any stock_prices row in the last N days.
    const hasRecentTrade = await companyHasRecentTrade(
      client,
      c.company_id,
      entry.require_recent_trade_days,
      asOf,
    );

    const decision = evaluateEntry(entry, {
      drillInterceptId: c.intercept_id,
      oreScore: c.ore_score,
      confidence: c.confidence,
      needsReview: c.needs_review,
      commodity: c.commodity,
      companyId: c.company_id,
      marketCapCad: c.company_market_cap_cad,
      underActivePromotion: c.under_active_promotion,
      hasRecentTrade,
      openPositionsCount,
      daysSinceLastBuyForCompany: daysSinceLastBuy,
    });

    if (!decision.accept) {
      bumpReject(summary, decision.reason);
      continue;
    }

    // We need a price estimate to convert position_size_cad -> shares.
    // Use the most recent close in stock_prices.
    const estPrice = await latestKnownClose(client, c.company_id);
    if (estPrice == null || estPrice <= 0) {
      bumpReject(summary, "no_recent_trade");
      continue;
    }

    const shares = round4(entry.position_size_cad / estPrice);
    if (shares <= 0) continue;

    const groupId = randomUUID();
    const row = {
      id: groupId,
      fund_id: rulesRow.fund.id,
      company_id: c.company_id,
      action: "open" as const,
      status: "pending_open" as const,
      trade_group_id: groupId,
      drill_intercept_id: c.intercept_id,
      rule_version: rulesRow.version,
      entry_rule_id: ENTRY_RULE_ID,
      exit_rule_id: null,
      shares,
      price: null,
      notional_cad: null,
      queued_at: new Date().toISOString(),
      executed_on: null,
      note: null,
    };
    const { error } = await client.from("fund_trades").insert(row);
    if (error) {
      summary.errors.push(`queue ${c.company_ticker}: ${error.message}`);
      continue;
    }
    summary.queued += 1;
    openPositionsCount += 1;
  }

  return summary;
}

// ---------------------------------------------------------------------------
// DB helpers
// ---------------------------------------------------------------------------

async function fetchCandidateIntercepts(
  client: SupabaseClient,
  oreScoreMin: number,
  asOf: Date,
  lookbackDays: number,
): Promise<InterceptCandidate[]> {
  const since = new Date(asOf);
  since.setUTCDate(since.getUTCDate() - lookbackDays);

  const { data, error } = await client
    .from("leaderboard_intercepts")
    .select(
      "intercept_id, company_id, ore_score, confidence, needs_review, commodity, intercept_published_at, under_active_promotion, company_ticker, company_exchange, company_market_cap_cad",
    )
    .gte("intercept_published_at", since.toISOString())
    .gte("ore_score", oreScoreMin)
    .order("ore_score", { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data ?? []) as unknown as InterceptCandidate[];
}

async function companyHasRecentTrade(
  client: SupabaseClient,
  companyId: string,
  withinDays: number,
  asOf: Date,
): Promise<boolean> {
  if (withinDays <= 0) return true;
  const since = new Date(asOf);
  since.setUTCDate(since.getUTCDate() - withinDays);
  const { count, error } = await client
    .from("stock_prices")
    .select("company_id", { count: "exact", head: true })
    .eq("company_id", companyId)
    .gte("date", since.toISOString().slice(0, 10));
  if (error) {
    console.warn("companyHasRecentTrade failed", error);
    return false;
  }
  return (count ?? 0) > 0;
}

async function latestKnownClose(
  client: SupabaseClient,
  companyId: string,
): Promise<number | null> {
  const { data, error } = await client
    .from("stock_prices")
    .select("close")
    .eq("company_id", companyId)
    .not("close", "is", null)
    .order("date", { ascending: false })
    .limit(1);
  if (error) return null;
  const v = (data ?? [])[0]?.close;
  return typeof v === "number" ? v : v == null ? null : Number(v);
}

function findLastBuyDate(
  trades: TradeLogEntry[],
  companyId: string,
): string | null {
  const opens = trades
    .filter(
      (t) =>
        t.company_id === companyId &&
        t.action === "open" &&
        t.status === "executed" &&
        t.executed_on,
    )
    .sort((a, b) => (a.executed_on! > b.executed_on! ? -1 : 1));
  return opens[0]?.executed_on ?? null;
}

function openifyPending(pending: TradeLogEntry[]): { companyId: string }[] {
  return pending.map((p) => ({ companyId: p.company_id }));
}

function bumpReject(summary: FundEntryRunSummary, reason: EntryReject): void {
  summary.rejections[reason] = (summary.rejections[reason] ?? 0) + 1;
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
