import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service";
import type {
  EngagementPaymentForm,
  EngagementScope,
  ExchangeCode,
} from "@/lib/pipeline/types";

// =============================================================================
// Types
// =============================================================================

export type PromoTimeRangeDays = 7 | 30 | 90 | 365;
export const PROMO_TIME_RANGES: PromoTimeRangeDays[] = [7, 30, 90, 365];
export const DEFAULT_PROMO_TIME_RANGE: PromoTimeRangeDays = 30;

export function parsePromoTimeRange(
  raw: string | string[] | undefined,
): PromoTimeRangeDays {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const n = value ? Number(value) : NaN;
  return (PROMO_TIME_RANGES.find((d) => d === n) ??
    DEFAULT_PROMO_TIME_RANGE) as PromoTimeRangeDays;
}

export interface PromoDisclosureRow {
  engagement_id: string;
  company_id: string;
  company_ticker: string;
  company_exchange: ExchangeCode;
  company_name: string;
  firm_name: string;
  firm_normalized: string;
  scope: EngagementScope | null;
  payment_form: EngagementPaymentForm | null;
  term_months: number | null;
  total_value_cad: number | null;
  starts_on: string | null;
  ends_on: string | null;
  excerpt: string | null;
  release_title: string;
  release_url: string;
  release_published_at: string;
}

export interface CompanyPromoExposure {
  company_id: string;
  company_ticker: string;
  company_exchange: ExchangeCode;
  company_name: string;
  active_engagements: number;
  promo_spend_cad_trailing_90d: number | null;
  last_engagement_announced_on: string | null;
  engagement_history_count: number;
  days_since_last_engagement: number | null;
}

export interface CompanyEngagement {
  id: string;
  firm_name: string;
  firm_normalized: string;
  scope: EngagementScope | null;
  payment_form: EngagementPaymentForm | null;
  term_months: number | null;
  total_value_cad: number | null;
  starts_on: string | null;
  ends_on: string | null;
  excerpt: string | null;
  release_title: string;
  release_url: string;
  release_published_at: string;
  is_active_now: boolean;
}

export interface FirmAggregate {
  firm_normalized: string;
  firm_name_sample: string;
  engagement_count: number;
  issuer_count: number;
  total_spend_cad: number | null;
  active_engagement_count: number;
  first_engagement_on: string | null;
  last_engagement_on: string | null;
}

// =============================================================================
// Public reads — safe to call from anywhere (RLS enforces public read)
// =============================================================================

export async function getPromoDisclosures(opts: {
  days?: PromoTimeRangeDays;
  limit?: number;
}): Promise<PromoDisclosureRow[]> {
  const days = opts.days ?? DEFAULT_PROMO_TIME_RANGE;
  const limit = opts.limit ?? 50;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const client = await createSupabaseServerClient();

  // We drive off marketing_engagements (1 row per disclosed contract) rather
  // than press_releases because a single release can disclose more than one
  // engagement, and we want each as its own feed item.
  const { data, error } = await client
    .from("marketing_engagements")
    .select(
      `
        id,
        firm_name,
        firm_normalized,
        scope,
        payment_form,
        term_months,
        total_value_cad,
        starts_on,
        ends_on,
        excerpt,
        created_at,
        companies!inner ( id, ticker, exchange, name ),
        press_releases!inner ( title, sedar_url, published_at )
      `,
    )
    .gte("created_at", since.toISOString())
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    console.error("getPromoDisclosures failed", error);
    return [];
  }

  type Raw = {
    id: string;
    firm_name: string;
    firm_normalized: string;
    scope: EngagementScope | null;
    payment_form: EngagementPaymentForm | null;
    term_months: number | null;
    total_value_cad: number | null;
    starts_on: string | null;
    ends_on: string | null;
    excerpt: string | null;
    companies:
      | { id: string; ticker: string; exchange: ExchangeCode; name: string }
      | { id: string; ticker: string; exchange: ExchangeCode; name: string }[]
      | null;
    press_releases:
      | { title: string; sedar_url: string; published_at: string }
      | { title: string; sedar_url: string; published_at: string }[]
      | null;
  };

  return (data ?? []).map((row) => {
    const r = row as unknown as Raw;
    const company = Array.isArray(r.companies) ? r.companies[0] : r.companies;
    const release = Array.isArray(r.press_releases)
      ? r.press_releases[0]
      : r.press_releases;
    return {
      engagement_id: r.id,
      company_id: company?.id ?? "",
      company_ticker: company?.ticker ?? "",
      company_exchange: (company?.exchange ?? "TSXV") as ExchangeCode,
      company_name: company?.name ?? "(unknown issuer)",
      firm_name: r.firm_name,
      firm_normalized: r.firm_normalized,
      scope: r.scope,
      payment_form: r.payment_form,
      term_months: r.term_months,
      total_value_cad: r.total_value_cad,
      starts_on: r.starts_on,
      ends_on: r.ends_on,
      excerpt: r.excerpt,
      release_title: release?.title ?? "(untitled release)",
      release_url: release?.sedar_url ?? "#",
      release_published_at: release?.published_at ?? new Date().toISOString(),
    };
  });
}

export async function getCompanyPromoExposure(
  companyId: string,
): Promise<CompanyPromoExposure | null> {
  const client = await createSupabaseServerClient();
  const { data, error } = await client
    .from("company_promo_exposure")
    .select("*")
    .eq("company_id", companyId)
    .maybeSingle();
  if (error) {
    console.error("getCompanyPromoExposure failed", error);
    return null;
  }
  if (!data) return null;
  return data as unknown as CompanyPromoExposure;
}

export async function getCompanyEngagementHistory(
  companyId: string,
): Promise<CompanyEngagement[]> {
  const client = await createSupabaseServerClient();
  const { data, error } = await client
    .from("marketing_engagements")
    .select(
      `
        id,
        firm_name,
        firm_normalized,
        scope,
        payment_form,
        term_months,
        total_value_cad,
        starts_on,
        ends_on,
        excerpt,
        press_releases!inner ( title, sedar_url, published_at )
      `,
    )
    .eq("company_id", companyId)
    .order("starts_on", { ascending: false, nullsFirst: false });
  if (error) {
    console.error("getCompanyEngagementHistory failed", error);
    return [];
  }

  type Raw = {
    id: string;
    firm_name: string;
    firm_normalized: string;
    scope: EngagementScope | null;
    payment_form: EngagementPaymentForm | null;
    term_months: number | null;
    total_value_cad: number | null;
    starts_on: string | null;
    ends_on: string | null;
    excerpt: string | null;
    press_releases:
      | { title: string; sedar_url: string; published_at: string }
      | { title: string; sedar_url: string; published_at: string }[]
      | null;
  };

  const today = new Date().toISOString().slice(0, 10);
  return (data ?? []).map((row) => {
    const r = row as unknown as Raw;
    const release = Array.isArray(r.press_releases)
      ? r.press_releases[0]
      : r.press_releases;
    const startsOk = r.starts_on == null || r.starts_on <= today;
    const endsOk = r.ends_on == null || r.ends_on >= today;
    return {
      id: r.id,
      firm_name: r.firm_name,
      firm_normalized: r.firm_normalized,
      scope: r.scope,
      payment_form: r.payment_form,
      term_months: r.term_months,
      total_value_cad: r.total_value_cad,
      starts_on: r.starts_on,
      ends_on: r.ends_on,
      excerpt: r.excerpt,
      release_title: release?.title ?? "(untitled release)",
      release_url: release?.sedar_url ?? "#",
      release_published_at: release?.published_at ?? new Date().toISOString(),
      is_active_now: startsOk && endsOk,
    };
  });
}

// =============================================================================
// Admin-only reads — must be gated with requireAdmin() before calling
// =============================================================================

/**
 * Firm-level aggregates. Admin-only per decisions.md row 19 — the caller is
 * responsible for checking `isCurrentUserAdmin()` first. This uses the
 * service-role client to bypass the anon/authenticated `revoke` on the view.
 */
export async function getFirmAggregates(opts: {
  limit?: number;
  minEngagements?: number;
}): Promise<FirmAggregate[]> {
  const limit = opts.limit ?? 100;
  const minEngagements = opts.minEngagements ?? 1;
  const client = createSupabaseServiceRoleClient();
  const { data, error } = await client
    .from("firm_promo_aggregates")
    .select("*")
    .gte("engagement_count", minEngagements)
    .order("active_engagement_count", { ascending: false })
    .order("engagement_count", { ascending: false })
    .limit(limit);
  if (error) {
    console.error("getFirmAggregates failed", error);
    return [];
  }
  return (data ?? []) as unknown as FirmAggregate[];
}

export interface FirmIssuerRow {
  company_id: string;
  company_ticker: string;
  company_exchange: ExchangeCode;
  company_name: string;
  engagement_count: number;
  most_recent_engagement_on: string | null;
  active_engagement_count: number;
}

/**
 * All issuers a given normalized firm has contracted with. Admin-only.
 */
export async function getFirmIssuers(
  firmNormalized: string,
): Promise<FirmIssuerRow[]> {
  const client = createSupabaseServiceRoleClient();
  const { data, error } = await client
    .from("marketing_engagements")
    .select(
      `
        company_id,
        starts_on,
        ends_on,
        companies!inner ( ticker, exchange, name )
      `,
    )
    .eq("firm_normalized", firmNormalized);
  if (error) {
    console.error("getFirmIssuers failed", error);
    return [];
  }

  type Raw = {
    company_id: string;
    starts_on: string | null;
    ends_on: string | null;
    companies:
      | { ticker: string; exchange: ExchangeCode; name: string }
      | { ticker: string; exchange: ExchangeCode; name: string }[]
      | null;
  };

  const today = new Date().toISOString().slice(0, 10);
  const grouped = new Map<string, FirmIssuerRow>();

  for (const raw of (data ?? []) as unknown as Raw[]) {
    const company = Array.isArray(raw.companies)
      ? raw.companies[0]
      : raw.companies;
    if (!company) continue;

    const existing = grouped.get(raw.company_id);
    const isActive =
      (raw.starts_on == null || raw.starts_on <= today) &&
      (raw.ends_on == null || raw.ends_on >= today);
    const startedOn = raw.starts_on;

    if (existing) {
      existing.engagement_count += 1;
      if (isActive) existing.active_engagement_count += 1;
      if (
        startedOn &&
        (!existing.most_recent_engagement_on ||
          startedOn > existing.most_recent_engagement_on)
      ) {
        existing.most_recent_engagement_on = startedOn;
      }
    } else {
      grouped.set(raw.company_id, {
        company_id: raw.company_id,
        company_ticker: company.ticker,
        company_exchange: company.exchange,
        company_name: company.name,
        engagement_count: 1,
        most_recent_engagement_on: startedOn,
        active_engagement_count: isActive ? 1 : 0,
      });
    }
  }

  return Array.from(grouped.values()).sort((a, b) => {
    if (b.active_engagement_count !== a.active_engagement_count) {
      return b.active_engagement_count - a.active_engagement_count;
    }
    return b.engagement_count - a.engagement_count;
  });
}

// =============================================================================
// Display helpers
// =============================================================================

export function formatEngagementScope(scope: EngagementScope | null): string {
  switch (scope) {
    case "ir":
      return "Investor Relations";
    case "marketing":
      return "Marketing";
    case "social_media":
      return "Social Media";
    case "newsletter":
      return "Newsletter";
    case "mixed":
      return "Mixed Scope";
    case "other":
      return "Other";
    case null:
      return "Unspecified";
  }
}

export function formatPaymentForm(form: EngagementPaymentForm | null): string {
  switch (form) {
    case "cash":
      return "Cash";
    case "shares":
      return "Shares";
    case "options":
      return "Options";
    case "mixed":
      return "Cash + Equity";
    case "other":
      return "Other";
    case null:
      return "—";
  }
}

export function formatPromoSpend(cad: number | null): string {
  if (cad == null || cad === 0) return "—";
  if (cad >= 1_000_000) return `$${(cad / 1_000_000).toFixed(2)}M`;
  if (cad >= 1_000) return `$${(cad / 1_000).toFixed(0)}K`;
  return `$${cad.toFixed(0)}`;
}
