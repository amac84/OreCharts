import type { SupabaseClient } from "@supabase/supabase-js";
import type { ExchangeCode } from "@/lib/pipeline/types";

// Positions reducer.
//
// fund_trades is append-only. Current holdings are a projection computed
// over the log. The DB view public.fund_open_positions gives us the gist,
// but server code often needs per-group detail (tiers already taken, peak
// since entry, company metadata) so this module reads the raw trade log
// and reduces in memory.

export interface TradeLogEntry {
  id: string;
  fund_id: string;
  company_id: string;
  action: "open" | "close";
  status: "pending_open" | "pending_close" | "executed" | "cancelled";
  trade_group_id: string;
  drill_intercept_id: string | null;
  rule_version: number;
  entry_rule_id: string | null;
  exit_rule_id: string | null;
  shares: number;
  price: number | null;
  notional_cad: number | null;
  queued_at: string;
  executed_on: string | null;
  created_at: string;
  note: string | null;
}

export interface OpenPositionState {
  fundId: string;
  companyId: string;
  tradeGroupId: string;
  openedOn: string;
  entryPrice: number;
  originalShares: number;
  sharesRemaining: number;
  costBasisCad: number;
  realizedProceedsCad: number;
  tiersTaken: string[];
  drillInterceptId: string | null;
  ruleVersion: number;
  backfilled: boolean;
  // Enriched later:
  companyTicker?: string;
  companyExchange?: ExchangeCode;
  companyName?: string;
}

export interface ClosedPositionState {
  fundId: string;
  companyId: string;
  tradeGroupId: string;
  openedOn: string;
  closedOn: string;
  entryPrice: number;
  blendedExitPrice: number;
  originalShares: number;
  costBasisCad: number;
  realizedProceedsCad: number;
  realizedPnlCad: number;
  realizedPnlPct: number;
  exitRules: string[];
  drillInterceptId: string | null;
  ruleVersion: number;
  backfilled: boolean;
  companyTicker?: string;
  companyExchange?: ExchangeCode;
  companyName?: string;
}

export interface ReducedState {
  open: OpenPositionState[];
  closed: ClosedPositionState[];
}

export function reduceTradeLog(trades: TradeLogEntry[]): ReducedState {
  const executed = trades.filter((t) => t.status === "executed");
  const byGroup = new Map<string, TradeLogEntry[]>();
  for (const t of executed) {
    const list = byGroup.get(t.trade_group_id) ?? [];
    list.push(t);
    byGroup.set(t.trade_group_id, list);
  }

  const open: OpenPositionState[] = [];
  const closed: ClosedPositionState[] = [];

  for (const [groupId, group] of byGroup.entries()) {
    group.sort((a, b) => a.queued_at.localeCompare(b.queued_at));
    const opens = group.filter((t) => t.action === "open");
    const closes = group.filter((t) => t.action === "close");
    if (opens.length === 0) continue;

    const openRow = opens[0];
    if (!openRow.price || !openRow.executed_on) continue;

    const originalShares = opens.reduce((acc, t) => acc + Number(t.shares), 0);
    const sharesClosed = closes.reduce((acc, t) => acc + Number(t.shares), 0);
    const costBasisCad = opens.reduce(
      (acc, t) => acc + Number(t.shares) * Number(t.price ?? 0),
      0,
    );
    const realizedProceedsCad = closes.reduce(
      (acc, t) => acc + Number(t.shares) * Number(t.price ?? 0),
      0,
    );
    const tiersTaken = Array.from(
      new Set(
        closes
          .map((t) => t.exit_rule_id)
          .filter((v): v is string => Boolean(v)),
      ),
    );
    const sharesRemaining = Math.max(0, originalShares - sharesClosed);

    const backfilled = openRow.note === "backfill";
    if (sharesRemaining > 0.0001) {
      open.push({
        fundId: openRow.fund_id,
        companyId: openRow.company_id,
        tradeGroupId: groupId,
        openedOn: openRow.executed_on,
        entryPrice: Number(openRow.price),
        originalShares,
        sharesRemaining,
        costBasisCad,
        realizedProceedsCad,
        tiersTaken,
        drillInterceptId: openRow.drill_intercept_id,
        ruleVersion: openRow.rule_version,
        backfilled,
      });
    } else if (closes.length > 0) {
      const lastClose = closes[closes.length - 1];
      const blendedExitPrice =
        sharesClosed > 0 ? realizedProceedsCad / sharesClosed : 0;
      const realizedPnlCad = realizedProceedsCad - costBasisCad;
      const realizedPnlPct =
        costBasisCad > 0 ? realizedPnlCad / costBasisCad : 0;
      closed.push({
        fundId: openRow.fund_id,
        companyId: openRow.company_id,
        tradeGroupId: groupId,
        openedOn: openRow.executed_on,
        closedOn: lastClose.executed_on ?? lastClose.queued_at.slice(0, 10),
        entryPrice: Number(openRow.price),
        blendedExitPrice,
        originalShares,
        costBasisCad,
        realizedProceedsCad,
        realizedPnlCad,
        realizedPnlPct,
        exitRules: tiersTaken,
        drillInterceptId: openRow.drill_intercept_id,
        ruleVersion: openRow.rule_version,
        backfilled,
      });
    }
  }

  open.sort((a, b) => (a.openedOn < b.openedOn ? 1 : -1));
  closed.sort((a, b) => (a.closedOn < b.closedOn ? 1 : -1));
  return { open, closed };
}

// ---------------------------------------------------------------------------
// DB-bound helpers
// ---------------------------------------------------------------------------

export async function getFundTradeLog(
  client: SupabaseClient,
  fundId: string,
): Promise<TradeLogEntry[]> {
  const { data, error } = await client
    .from("fund_trades")
    .select(
      "id, fund_id, company_id, action, status, trade_group_id, drill_intercept_id, rule_version, entry_rule_id, exit_rule_id, shares, price, notional_cad, queued_at, executed_on, created_at, note",
    )
    .eq("fund_id", fundId)
    .order("queued_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as unknown as TradeLogEntry[];
}

export async function getAllExecutedTrades(
  client: SupabaseClient,
): Promise<TradeLogEntry[]> {
  const { data, error } = await client
    .from("fund_trades")
    .select(
      "id, fund_id, company_id, action, status, trade_group_id, drill_intercept_id, rule_version, entry_rule_id, exit_rule_id, shares, price, notional_cad, queued_at, executed_on, created_at, note",
    )
    .eq("status", "executed")
    .order("queued_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as unknown as TradeLogEntry[];
}

export interface CompanyLookup {
  id: string;
  ticker: string;
  exchange: ExchangeCode;
  name: string;
}

export async function getCompaniesByIds(
  client: SupabaseClient,
  ids: string[],
): Promise<Map<string, CompanyLookup>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await client
    .from("companies")
    .select("id, ticker, exchange, name")
    .in("id", Array.from(new Set(ids)));
  if (error) throw error;
  const map = new Map<string, CompanyLookup>();
  for (const row of (data ?? []) as unknown as CompanyLookup[]) {
    map.set(row.id, row);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Cash accounting
// ---------------------------------------------------------------------------
//
// v1 rule: each fund has a fixed starting cash pool (funds.starting_nav_cad).
// Every executed open consumes its notional; every executed close adds the
// proceeds back. Cash cannot be created or destroyed — it flows between the
// pool and live holdings.

export function computeFundCash(
  startingNavCad: number,
  trades: TradeLogEntry[],
): number {
  let cash = startingNavCad;
  for (const t of trades) {
    if (t.status !== "executed" || t.notional_cad == null) continue;
    if (t.action === "open") cash -= Number(t.notional_cad);
    else if (t.action === "close") cash += Number(t.notional_cad);
  }
  return cash;
}
