import type { SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import {
  loadAllFundsWithRules,
  isoDate,
  daysBetween,
  type FundRulesRow,
} from "@/lib/funds/engine-shared";
import {
  evaluateExits,
  type ExitFire,
  type ExitRule,
  type PositionState,
} from "@/lib/funds/rules";
import {
  getFundTradeLog,
  reduceTradeLog,
  getCompaniesByIds,
  type OpenPositionState,
} from "@/lib/funds/positions";
import { getHistory } from "@/lib/funds/price-cache";

// Exit engine.
//
// Runs daily after market close. For every active fund:
//   1. Reduces fund_trades into current open positions.
//   2. For each open position, fetches the local price history since
//      entry (refreshing the local cache from Yahoo if needed).
//   3. Computes peak_price_since_entry and days_since_last_catalyst.
//   4. Applies exit rules in priority order (evaluateExits returns the
//      first rule that fires).
//   5. Inserts the resulting close row as either executed (execute_at =
//      close, priced at today's close) or pending_close (execute_at =
//      next_open, to be filled by the execution engine tomorrow).

const CATALYST_LOOKBACK_SAFETY_DAYS = 120;

export interface ExitEngineSummary {
  processedAt: string;
  funds: Array<FundExitRunSummary>;
}

export interface FundExitRunSummary {
  fundSlug: string;
  fundId: string;
  ruleVersion: number;
  positionsEvaluated: number;
  closesExecuted: number;
  closesPending: number;
  holds: number;
  errors: string[];
}

export async function runExitEngine(args: {
  client: SupabaseClient;
  asOf?: Date;
}): Promise<ExitEngineSummary> {
  const { client } = args;
  const asOf = args.asOf ?? new Date();
  const today = isoDate(asOf);

  const fundsWithRules = await loadAllFundsWithRules(client);
  const summaries: FundExitRunSummary[] = [];

  for (const rr of fundsWithRules) {
    summaries.push(
      await runForFund({ client, rulesRow: rr, asOf, today }),
    );
  }

  return {
    processedAt: asOf.toISOString(),
    funds: summaries,
  };
}

async function runForFund(args: {
  client: SupabaseClient;
  rulesRow: FundRulesRow;
  asOf: Date;
  today: string;
}): Promise<FundExitRunSummary> {
  const { client, rulesRow, asOf, today } = args;
  const summary: FundExitRunSummary = {
    fundSlug: rulesRow.fund.slug,
    fundId: rulesRow.fund.id,
    ruleVersion: rulesRow.version,
    positionsEvaluated: 0,
    closesExecuted: 0,
    closesPending: 0,
    holds: 0,
    errors: [],
  };

  let tradeLog;
  try {
    tradeLog = await getFundTradeLog(client, rulesRow.fund.id);
  } catch (err) {
    summary.errors.push(`trade log: ${errMsg(err)}`);
    return summary;
  }
  const reduced = reduceTradeLog(tradeLog);

  if (reduced.open.length === 0) return summary;

  const companies = await getCompaniesByIds(
    client,
    reduced.open.map((p) => p.companyId),
  );

  for (const pos of reduced.open) {
    summary.positionsEvaluated += 1;
    try {
      const company = companies.get(pos.companyId);
      if (!company) {
        summary.errors.push(`missing company ${pos.companyId}`);
        continue;
      }
      const bars = await getHistory({
        client,
        request: {
          companyId: pos.companyId,
          ticker: company.ticker,
          exchange: company.exchange,
        },
        from: pos.openedOn,
        to: today,
      });
      if (bars.length === 0) {
        summary.errors.push(
          `no bars for ${company.ticker} since ${pos.openedOn}`,
        );
        continue;
      }

      const peak = Math.max(
        pos.entryPrice,
        ...bars.map((b) => b.high ?? b.close ?? 0).filter((n) => n > 0),
      );
      const latest = bars[bars.length - 1];
      const currentPrice = latest.close ?? latest.open ?? pos.entryPrice;

      const daysSinceLastCatalyst = await daysSinceLastOreScoreAbove({
        client,
        companyId: pos.companyId,
        threshold: getNoCatalystThreshold(rulesRow.rules.exits),
        asOf,
      });

      const state: PositionState = {
        entryPrice: pos.entryPrice,
        currentPrice,
        peakPriceSinceEntry: peak,
        holdingDays: daysBetween(today, pos.openedOn),
        sharesRemaining: pos.sharesRemaining,
        originalShares: pos.originalShares,
        tiersTaken: pos.tiersTaken,
        daysSinceLastOreScoreAbove: daysSinceLastCatalyst,
        oreScoreThresholdForCatalyst: getNoCatalystThreshold(
          rulesRow.rules.exits,
        ),
      };

      const fire = evaluateExits(rulesRow.rules.exits, state);
      if (!fire) {
        summary.holds += 1;
        continue;
      }

      await emitClose({
        client,
        fundId: rulesRow.fund.id,
        ruleVersion: rulesRow.version,
        position: pos,
        fire,
        today,
        closePriceToday: currentPrice,
      });

      if (fire.executeAt === "close") summary.closesExecuted += 1;
      else summary.closesPending += 1;
    } catch (err) {
      summary.errors.push(`pos ${pos.tradeGroupId}: ${errMsg(err)}`);
    }
  }

  return summary;
}

// ---------------------------------------------------------------------------
// Writing closes
// ---------------------------------------------------------------------------

async function emitClose(args: {
  client: SupabaseClient;
  fundId: string;
  ruleVersion: number;
  position: OpenPositionState;
  fire: ExitFire;
  today: string;
  closePriceToday: number;
}): Promise<void> {
  const { client, fundId, ruleVersion, position, fire, today, closePriceToday } =
    args;

  // Close-at-close rules execute immediately at today's close price.
  // Close-at-next-open rules are queued as pending_close — the execution
  // engine will fill them at tomorrow's open.
  const executeNow = fire.executeAt === "close";
  const row = {
    id: randomUUID(),
    fund_id: fundId,
    company_id: position.companyId,
    action: "close" as const,
    status: executeNow ? ("executed" as const) : ("pending_close" as const),
    trade_group_id: position.tradeGroupId,
    drill_intercept_id: null,
    rule_version: ruleVersion,
    entry_rule_id: null,
    exit_rule_id: fire.ruleId,
    shares: round4(fire.sharesToSell),
    price: executeNow ? closePriceToday : null,
    notional_cad: executeNow ? round2(fire.sharesToSell * closePriceToday) : null,
    queued_at: new Date().toISOString(),
    executed_on: executeNow ? today : null,
    note: null,
  };
  const { error } = await client.from("fund_trades").insert(row);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Catalyst lookback
// ---------------------------------------------------------------------------

async function daysSinceLastOreScoreAbove(args: {
  client: SupabaseClient;
  companyId: string;
  threshold: number;
  asOf: Date;
}): Promise<number | null> {
  const { client, companyId, threshold, asOf } = args;
  const since = new Date(asOf);
  since.setUTCDate(since.getUTCDate() - CATALYST_LOOKBACK_SAFETY_DAYS);

  const { data, error } = await client
    .from("drill_intercepts")
    .select("intercept_published_at")
    .eq("company_id", companyId)
    .gte("ore_score", threshold)
    .gte("intercept_published_at", since.toISOString())
    .order("intercept_published_at", { ascending: false })
    .limit(1);
  if (error) {
    console.warn("daysSinceLastOreScoreAbove failed", error);
    return null;
  }
  const row = (data ?? [])[0];
  if (!row) return null;
  const isoStr = row.intercept_published_at as string;
  return daysBetween(isoDate(asOf), isoStr.slice(0, 10));
}

function getNoCatalystThreshold(exits: ExitRule[]): number {
  const nc = exits.find((e) => e.type === "no_catalyst");
  return nc?.ore_score_threshold ?? 50;
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
