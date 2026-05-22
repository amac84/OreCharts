import { createSupabaseServerClient } from "@/lib/supabase/server";
import { parseFundRules, type FundRules } from "@/lib/funds/rules";

// Supabase's PostgrestError has non-enumerable properties that turn into
// `{}` when handed straight to console.error. This helper extracts the
// useful fields so logs are actually useful.
function fmtPgError(err: unknown): string {
  if (!err || typeof err !== "object") return String(err);
  const e = err as {
    message?: string;
    details?: string;
    hint?: string;
    code?: string;
  };
  const parts = [
    e.message && `message=${e.message}`,
    e.code && `code=${e.code}`,
    e.details && `details=${e.details}`,
    e.hint && `hint=${e.hint}`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" | ") : JSON.stringify(err);
}
import {
  reduceTradeLog,
  getCompaniesByIds,
  computeFundCash,
  type TradeLogEntry,
  type OpenPositionState,
  type ClosedPositionState,
} from "@/lib/funds/positions";
import type { ExchangeCode } from "@/lib/pipeline/types";

// Read-side helpers for the public /funds pages. Uses the standard
// server Supabase client (anon key with public-read RLS) so rendering
// respects the same policies as the anonymous web visitor.

export interface PublicFund {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  description: string | null;
  startingNavCad: number;
  inceptionDate: string;
  isActive: boolean;
}

export interface NavPoint {
  date: string;
  cash: number;
  holdings: number;
  nav: number;
  gdxj: number | null;
  xau: number | null;
}

export interface FundOverview {
  fund: PublicFund;
  latestNav: number;
  returnPct: number | null;
  openPositions: number;
  lastTradeDate: string | null;
  navHistory: NavPoint[];
}

export async function listFunds(): Promise<FundOverview[]> {
  const client = await createSupabaseServerClient();
  const { data: fundRows, error } = await client
    .from("funds")
    .select("id, slug, name, tagline, description, starting_nav_cad, inception_date, is_active")
    .eq("is_active", true)
    .order("slug", { ascending: true });
  if (error) {
    console.error("listFunds failed:", fmtPgError(error));
    return [];
  }

  const result: FundOverview[] = [];
  for (const row of (fundRows ?? []) as unknown as Array<PublicFundRow>) {
    const fund = mapFundRow(row);
    const [navHistory, tradesAgg] = await Promise.all([
      readNavHistory(fund.id),
      readTradeAggregates(fund.id),
    ]);
    const latestNav = navHistory[navHistory.length - 1]?.nav ?? fund.startingNavCad;
    const returnPct =
      fund.startingNavCad > 0
        ? (latestNav - fund.startingNavCad) / fund.startingNavCad
        : null;
    result.push({
      fund,
      latestNav,
      returnPct,
      openPositions: tradesAgg.openPositions,
      lastTradeDate: tradesAgg.lastTradeDate,
      navHistory,
    });
  }
  return result;
}

export async function getFundBySlug(slug: string): Promise<PublicFund | null> {
  const client = await createSupabaseServerClient();
  const { data, error } = await client
    .from("funds")
    .select("id, slug, name, tagline, description, starting_nav_cad, inception_date, is_active")
    .eq("slug", slug)
    .maybeSingle();
  if (error) {
    console.error("getFundBySlug failed:", fmtPgError(error));
    return null;
  }
  if (!data) return null;
  return mapFundRow(data as unknown as PublicFundRow);
}

export interface FundDetail {
  fund: PublicFund;
  navHistory: NavPoint[];
  open: EnrichedOpenPosition[];
  closed: EnrichedClosedPosition[];
  cashCad: number;
  holdingsValueCad: number;
  totalNavCad: number;
  returnPct: number | null;
  currentRules: { version: number; rules: FundRules };
}

export interface EnrichedOpenPosition extends OpenPositionState {
  companyTicker: string;
  companyExchange: ExchangeCode;
  companyName: string;
  currentPrice: number | null;
  unrealizedPnlCad: number | null;
  unrealizedPnlPct: number | null;
  daysHeld: number;
}

export interface EnrichedClosedPosition extends ClosedPositionState {
  companyTicker: string;
  companyExchange: ExchangeCode;
  companyName: string;
  daysHeld: number;
}

export async function getFundDetail(slug: string): Promise<FundDetail | null> {
  const fund = await getFundBySlug(slug);
  if (!fund) return null;

  const client = await createSupabaseServerClient();

  const [{ data: trades }, { data: rulesRow }] = await Promise.all([
    client
      .from("fund_trades")
      .select(
        "id, fund_id, company_id, action, status, trade_group_id, drill_intercept_id, rule_version, entry_rule_id, exit_rule_id, shares, price, notional_cad, queued_at, executed_on, created_at, note",
      )
      .eq("fund_id", fund.id)
      .eq("status", "executed")
      .order("queued_at", { ascending: true }),
    client
      .from("fund_rules")
      .select("version, rules_json")
      .eq("fund_id", fund.id)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const log = (trades ?? []) as unknown as TradeLogEntry[];
  const reduced = reduceTradeLog(log);
  const navHistory = await readNavHistory(fund.id);

  const companyIds = [
    ...reduced.open.map((p) => p.companyId),
    ...reduced.closed.map((p) => p.companyId),
  ];
  const companies = await getCompaniesByIds(client, companyIds);

  // Enrich open positions with live prices. For simplicity on the public
  // page we use the last NAV snapshot's mark price per position. Since the
  // NAV job runs after close and stores the mark, this is consistent with
  // the charted NAV number.
  const latestNav = navHistory[navHistory.length - 1];
  const latestDate = latestNav?.date ?? null;

  const open: EnrichedOpenPosition[] = [];
  for (const pos of reduced.open) {
    const company = companies.get(pos.companyId);
    const currentPrice = latestDate
      ? await readMarkPrice(pos.companyId, latestDate)
      : null;
    const unrealizedPnlCad =
      currentPrice != null
        ? currentPrice * pos.sharesRemaining -
          (pos.costBasisCad -
            (pos.originalShares - pos.sharesRemaining) * pos.entryPrice)
        : null;
    const unrealizedPnlPct =
      currentPrice != null && pos.entryPrice > 0
        ? (currentPrice - pos.entryPrice) / pos.entryPrice
        : null;
    open.push({
      ...pos,
      companyTicker: company?.ticker ?? "?",
      companyExchange: (company?.exchange ?? "TSXV") as ExchangeCode,
      companyName: company?.name ?? pos.companyId,
      currentPrice,
      unrealizedPnlCad,
      unrealizedPnlPct,
      daysHeld: daysBetweenIso(isoToday(), pos.openedOn),
    });
  }

  const closed: EnrichedClosedPosition[] = reduced.closed.map((pos) => {
    const company = companies.get(pos.companyId);
    return {
      ...pos,
      companyTicker: company?.ticker ?? "?",
      companyExchange: (company?.exchange ?? "TSXV") as ExchangeCode,
      companyName: company?.name ?? pos.companyId,
      daysHeld: daysBetweenIso(pos.closedOn, pos.openedOn),
    };
  });

  const cashCad = computeFundCash(fund.startingNavCad, log);
  const holdingsValueCad = open.reduce(
    (acc, p) => acc + (p.currentPrice ?? p.entryPrice) * p.sharesRemaining,
    0,
  );
  const totalNavCad = cashCad + holdingsValueCad;
  const returnPct =
    fund.startingNavCad > 0
      ? (totalNavCad - fund.startingNavCad) / fund.startingNavCad
      : null;

  const currentRules = rulesRow
    ? {
        version: (rulesRow as { version: number }).version,
        rules: parseFundRules((rulesRow as { rules_json: unknown }).rules_json),
      }
    : null;

  return {
    fund,
    navHistory,
    open,
    closed,
    cashCad: round2(cashCad),
    holdingsValueCad: round2(holdingsValueCad),
    totalNavCad: round2(totalNavCad),
    returnPct,
    currentRules: currentRules ?? {
      version: 0,
      rules: { entry: defaultEntry(), exits: [] },
    },
  };
}

// ---------------------------------------------------------------------------
// Trade detail
// ---------------------------------------------------------------------------

export interface TradeGroupDetail {
  fund: PublicFund;
  tradeGroupId: string;
  company: { id: string; ticker: string; exchange: ExchangeCode; name: string } | null;
  open: TradeLogEntry | null;
  closes: TradeLogEntry[];
  drillIntercept: DrillInterceptRow | null;
  ruleVersion: number;
}

export interface DrillInterceptRow {
  id: string;
  hole_id: string | null;
  project_name: string | null;
  commodity: string;
  grade: number;
  grade_unit: string;
  width_m: number;
  au_eq_g_t: number | null;
  ore_score: number | null;
  intercept_published_at: string;
  press_release_id: string;
  release_title: string | null;
  release_url: string | null;
}

export async function getTradeGroup(args: {
  slug: string;
  groupId: string;
}): Promise<TradeGroupDetail | null> {
  const fund = await getFundBySlug(args.slug);
  if (!fund) return null;

  const client = await createSupabaseServerClient();
  const { data: trades } = await client
    .from("fund_trades")
    .select(
      "id, fund_id, company_id, action, status, trade_group_id, drill_intercept_id, rule_version, entry_rule_id, exit_rule_id, shares, price, notional_cad, queued_at, executed_on, created_at, note",
    )
    .eq("fund_id", fund.id)
    .eq("trade_group_id", args.groupId)
    .order("queued_at", { ascending: true });

  const rows = (trades ?? []) as unknown as TradeLogEntry[];
  if (rows.length === 0) return null;

  const openRow = rows.find(
    (t) => t.action === "open" && t.status === "executed",
  );
  const closes = rows.filter(
    (t) => t.action === "close" && t.status === "executed",
  );

  let drillIntercept: DrillInterceptRow | null = null;
  if (openRow?.drill_intercept_id) {
    const { data } = await client
      .from("drill_intercepts")
      .select(
        `
          id, hole_id, project_name, commodity, grade, grade_unit, width_m,
          au_eq_g_t, ore_score, intercept_published_at, press_release_id,
          press_releases!inner ( title, sedar_url )
        `,
      )
      .eq("id", openRow.drill_intercept_id)
      .maybeSingle();
    if (data) {
      const row = data as unknown as DrillInterceptRow & {
        press_releases:
          | { title: string | null; sedar_url: string | null }
          | Array<{ title: string | null; sedar_url: string | null }>
          | null;
      };
      const pr = Array.isArray(row.press_releases)
        ? row.press_releases[0]
        : row.press_releases;
      drillIntercept = {
        id: row.id,
        hole_id: row.hole_id,
        project_name: row.project_name,
        commodity: row.commodity,
        grade: Number(row.grade),
        grade_unit: row.grade_unit,
        width_m: Number(row.width_m),
        au_eq_g_t: row.au_eq_g_t == null ? null : Number(row.au_eq_g_t),
        ore_score: row.ore_score == null ? null : Number(row.ore_score),
        intercept_published_at: row.intercept_published_at,
        press_release_id: row.press_release_id,
        release_title: pr?.title ?? null,
        release_url: pr?.sedar_url ?? null,
      };
    }
  }

  const companies = await getCompaniesByIds(client, [rows[0].company_id]);
  const company = companies.get(rows[0].company_id) ?? null;

  return {
    fund,
    tradeGroupId: args.groupId,
    company,
    open: openRow ?? null,
    closes,
    drillIntercept,
    ruleVersion: rows[0].rule_version,
  };
}

// ---------------------------------------------------------------------------
// Rules history
// ---------------------------------------------------------------------------

export interface RulesHistoryEntry {
  fund: PublicFund;
  versions: Array<{
    version: number;
    effectiveFrom: string;
    notes: string | null;
    rules: FundRules;
  }>;
}

export async function getAllRulesHistory(): Promise<RulesHistoryEntry[]> {
  const client = await createSupabaseServerClient();
  const { data: fundRows } = await client
    .from("funds")
    .select("id, slug, name, tagline, description, starting_nav_cad, inception_date, is_active")
    .order("slug", { ascending: true });

  const result: RulesHistoryEntry[] = [];
  for (const row of (fundRows ?? []) as unknown as PublicFundRow[]) {
    const fund = mapFundRow(row);
    const { data: versions } = await client
      .from("fund_rules")
      .select("version, effective_from, notes, rules_json")
      .eq("fund_id", fund.id)
      .order("version", { ascending: false });
    const parsed = ((versions ?? []) as unknown as Array<{
      version: number;
      effective_from: string;
      notes: string | null;
      rules_json: unknown;
    }>).map((v) => ({
      version: v.version,
      effectiveFrom: v.effective_from,
      notes: v.notes,
      rules: parseFundRules(v.rules_json),
    }));
    result.push({ fund, versions: parsed });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

interface PublicFundRow {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  description: string | null;
  starting_nav_cad: number | string;
  inception_date: string;
  is_active: boolean;
}

function mapFundRow(r: PublicFundRow): PublicFund {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    tagline: r.tagline,
    description: r.description,
    startingNavCad: Number(r.starting_nav_cad),
    inceptionDate: r.inception_date,
    isActive: r.is_active,
  };
}

async function readNavHistory(fundId: string): Promise<NavPoint[]> {
  const client = await createSupabaseServerClient();
  const { data, error } = await client
    .from("fund_nav_history")
    .select("date, cash_cad, holdings_value_cad, total_nav_cad, benchmark_gdxj, benchmark_xau")
    .eq("fund_id", fundId)
    .order("date", { ascending: true });
  if (error) return [];
  return ((data ?? []) as Array<{
    date: string;
    cash_cad: number | string;
    holdings_value_cad: number | string;
    total_nav_cad: number | string;
    benchmark_gdxj: number | string | null;
    benchmark_xau: number | string | null;
  }>).map((r) => ({
    date: r.date.slice(0, 10),
    cash: Number(r.cash_cad),
    holdings: Number(r.holdings_value_cad),
    nav: Number(r.total_nav_cad),
    gdxj: r.benchmark_gdxj == null ? null : Number(r.benchmark_gdxj),
    xau: r.benchmark_xau == null ? null : Number(r.benchmark_xau),
  }));
}

async function readTradeAggregates(fundId: string): Promise<{
  openPositions: number;
  lastTradeDate: string | null;
}> {
  const client = await createSupabaseServerClient();
  const { data } = await client
    .from("fund_trades")
    .select("action, executed_on, trade_group_id, shares, status")
    .eq("fund_id", fundId)
    .eq("status", "executed");
  const rows = (data ?? []) as Array<{
    action: "open" | "close";
    executed_on: string | null;
    trade_group_id: string;
    shares: number | string;
  }>;
  const groups = new Map<string, { opened: number; closed: number }>();
  let lastTradeDate: string | null = null;
  for (const r of rows) {
    const g = groups.get(r.trade_group_id) ?? { opened: 0, closed: 0 };
    const s = Number(r.shares);
    if (r.action === "open") g.opened += s;
    else g.closed += s;
    groups.set(r.trade_group_id, g);
    if (r.executed_on && (!lastTradeDate || r.executed_on > lastTradeDate)) {
      lastTradeDate = r.executed_on;
    }
  }
  let openPositions = 0;
  for (const { opened, closed } of groups.values()) {
    if (opened - closed > 0.0001) openPositions += 1;
  }
  return { openPositions, lastTradeDate };
}

async function readMarkPrice(
  companyId: string,
  date: string,
): Promise<number | null> {
  const client = await createSupabaseServerClient();
  const { data } = await client
    .from("stock_prices")
    .select("close")
    .eq("company_id", companyId)
    .lte("date", date)
    .order("date", { ascending: false })
    .limit(1);
  const row = (data ?? [])[0];
  if (!row) return null;
  return row.close == null ? null : Number(row.close);
}

function isoToday(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysBetweenIso(a: string, b: string): number {
  const ms =
    new Date(`${a}T00:00:00Z`).getTime() -
    new Date(`${b}T00:00:00Z`).getTime();
  return Math.max(0, Math.round(ms / (24 * 60 * 60 * 1000)));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function defaultEntry(): FundRules["entry"] {
  return {
    ore_score_min: 0,
    confidence_min: 0,
    require_not_review: false,
    commodity_whitelist: null,
    max_market_cap_cad: 0,
    exclude_promoted: false,
    require_recent_trade_days: 0,
    max_open_positions: 0,
    reentry_cooldown_days: 0,
    position_size_cad: 0,
  };
}
