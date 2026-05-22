import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { GradeUnit } from "@/lib/au-eq";

// All public leaderboard reads share this shape.
// Backed by the `leaderboard_intercepts` SQL view.

export type LeaderboardRow = {
  intercept_id: string;
  press_release_id: string;
  company_id: string;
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
  grade_x_width: number | null;
  intercept_published_at: string;
  ore_score: number;
  /** True when the issuer had a live marketing / IR engagement on the release date. */
  under_active_promotion: boolean;
  company_ticker: string;
  company_exchange: "TSX" | "TSXV" | "CSE";
  company_name: string;
  company_primary_commodity: string | null;
  company_market_cap_cad: number | null;
  release_title: string;
  release_url: string;
};

export type TimeRangeDays = 1 | 7 | 30 | 90;
export const TIME_RANGES: TimeRangeDays[] = [1, 7, 30, 90];
export const DEFAULT_TIME_RANGE: TimeRangeDays = 7;

// Commodities we surface as their own sub-leaderboard. Order is meaningful —
// it drives the tab order in the UI.
export const FEATURED_COMMODITIES = [
  "gold",
  "silver",
  "copper",
  "zinc",
  "nickel",
  "uranium",
  "lithium",
] as const;

export type FeaturedCommodity = (typeof FEATURED_COMMODITIES)[number];

export function isFeaturedCommodity(value: string): value is FeaturedCommodity {
  return (FEATURED_COMMODITIES as readonly string[]).includes(value);
}

export interface LeaderboardQuery {
  /** Lookback window in days. Defaults to DEFAULT_TIME_RANGE. */
  days?: TimeRangeDays;
  /** Optional commodity filter. Omit for the overall leaderboard. */
  commodity?: string;
  /** Result cap. Defaults to 50. */
  limit?: number;
}

const DEFAULT_LIMIT = 50;

export async function getLeaderboard(
  query: LeaderboardQuery = {},
): Promise<LeaderboardRow[]> {
  const days = query.days ?? DEFAULT_TIME_RANGE;
  const limit = query.limit ?? DEFAULT_LIMIT;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const client = await createSupabaseServerClient();
  let q = client
    .from("leaderboard_intercepts")
    .select("*")
    .gte("intercept_published_at", since.toISOString())
    .order("ore_score", { ascending: false })
    .order("au_eq_g_t", { ascending: false })
    .limit(limit);

  if (query.commodity) {
    q = q.eq("commodity", query.commodity.toLowerCase());
  }

  const { data, error } = await q;
  if (error) {
    console.error("getLeaderboard failed", error);
    return [];
  }
  return (data ?? []) as unknown as LeaderboardRow[];
}

/** Parse + clamp a `?days=` query param value. */
export function parseTimeRange(raw: string | string[] | undefined): TimeRangeDays {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const n = value ? Number(value) : NaN;
  return (TIME_RANGES.find((d) => d === n) ?? DEFAULT_TIME_RANGE) as TimeRangeDays;
}
