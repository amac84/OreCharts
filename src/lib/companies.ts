import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service";
import type { ExchangeCode } from "@/lib/pipeline/types";
import type { GradeUnit } from "@/lib/au-eq";

// -----------------------------------------------------------------------------
// URL <-> exchange code conversions
// -----------------------------------------------------------------------------

const URL_TO_EXCHANGE: Record<string, ExchangeCode> = {
  tsx: "TSX",
  tsxv: "TSXV",
  "tsx-v": "TSXV",
  cse: "CSE",
};

export function urlToExchange(value: string): ExchangeCode | null {
  return URL_TO_EXCHANGE[value.trim().toLowerCase()] ?? null;
}

export function exchangeToUrl(value: ExchangeCode): string {
  return value.toLowerCase();
}

// -----------------------------------------------------------------------------
// Types
// -----------------------------------------------------------------------------

export interface CompanyRecord {
  id: string;
  ticker: string;
  exchange: ExchangeCode;
  name: string;
  primary_commodity: string | null;
  commodities: string[] | null;
  market_cap_cad: number | null;
  website: string | null;
  description: string | null;
  created_at: string;
}

export interface CompanyDrillRow {
  intercept_id: string;
  press_release_id: string;
  hole_id: string | null;
  project_name: string | null;
  from_m: number | null;
  to_m: number | null;
  width_m: number;
  true_width_m: number | null;
  commodity: string;
  grade: number;
  grade_unit: GradeUnit;
  au_eq_g_t: number | null;
  ore_score: number | null;
  intercept_published_at: string;
  release_title: string;
  release_url: string;
}

// -----------------------------------------------------------------------------
// Reads
// -----------------------------------------------------------------------------

export async function getCompany(
  ticker: string,
  exchange: ExchangeCode,
): Promise<CompanyRecord | null> {
  const client = await createSupabaseServerClient();
  const { data, error } = await client
    .from("companies")
    .select(
      "id, ticker, exchange, name, primary_commodity, commodities, market_cap_cad, website, description, created_at",
    )
    .eq("ticker", ticker.toUpperCase())
    .eq("exchange", exchange)
    .maybeSingle();
  if (error) {
    console.error("getCompany failed", error);
    return null;
  }
  return data as unknown as CompanyRecord | null;
}

export async function getCompanyDrillResults(
  companyId: string,
  limit = 100,
): Promise<CompanyDrillRow[]> {
  const client = await createSupabaseServerClient();
  const { data, error } = await client
    .from("drill_intercepts")
    .select(
      `
        id,
        press_release_id,
        hole_id,
        project_name,
        from_m,
        to_m,
        width_m,
        true_width_m,
        commodity,
        grade,
        grade_unit,
        au_eq_g_t,
        ore_score,
        intercept_published_at,
        press_releases!inner ( title, sedar_url )
      `,
    )
    .eq("company_id", companyId)
    .eq("needs_review", false)
    .order("intercept_published_at", { ascending: false })
    .order("ore_score", { ascending: false, nullsFirst: false })
    .limit(limit);
  if (error) {
    console.error("getCompanyDrillResults failed", error);
    return [];
  }

  type Row = {
    id: string;
    press_release_id: string;
    hole_id: string | null;
    project_name: string | null;
    from_m: number | null;
    to_m: number | null;
    width_m: number;
    true_width_m: number | null;
    commodity: string;
    grade: number;
    grade_unit: GradeUnit;
    au_eq_g_t: number | null;
    ore_score: number | null;
    intercept_published_at: string;
    press_releases: { title: string; sedar_url: string } | { title: string; sedar_url: string }[] | null;
  };

  return (data ?? []).map((row) => {
    const r = row as unknown as Row;
    const rel = Array.isArray(r.press_releases)
      ? r.press_releases[0]
      : r.press_releases;
    return {
      intercept_id: r.id,
      press_release_id: r.press_release_id,
      hole_id: r.hole_id,
      project_name: r.project_name,
      from_m: r.from_m,
      to_m: r.to_m,
      width_m: r.width_m,
      true_width_m: r.true_width_m,
      commodity: r.commodity,
      grade: r.grade,
      grade_unit: r.grade_unit,
      au_eq_g_t: r.au_eq_g_t,
      ore_score: r.ore_score,
      intercept_published_at: r.intercept_published_at,
      release_title: rel?.title ?? "(untitled release)",
      release_url: rel?.sedar_url ?? "#",
    };
  });
}

// -----------------------------------------------------------------------------
// Writes
// -----------------------------------------------------------------------------

/**
 * Refresh a company's cached market cap. Called opportunistically from the
 * company page when we fetch fresh stock data — keeps future OreScore
 * calculations using a reasonable cap value without running a scheduled job.
 *
 * Silently swallows errors: this is an optimization, not a critical path.
 */
export async function refreshCompanyMarketCap(args: {
  companyId: string;
  marketCapCad: number | null;
}): Promise<void> {
  if (args.marketCapCad == null || !Number.isFinite(args.marketCapCad)) return;
  try {
    const client = createSupabaseServiceRoleClient();
    await client
      .from("companies")
      .update({ market_cap_cad: Math.round(args.marketCapCad) })
      .eq("id", args.companyId);
  } catch (err) {
    console.warn("refreshCompanyMarketCap failed", err);
  }
}
