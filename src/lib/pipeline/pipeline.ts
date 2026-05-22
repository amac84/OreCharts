import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service";
import { extractIntercepts } from "@/lib/pipeline/extractor";
import { normalizeFirmName } from "@/lib/pipeline/firm-normalize";
import { scrapeRelease } from "@/lib/pipeline/scraper";
import {
  loadMetalPrices,
  scoreIntercepts,
  type ScoredIntercept,
} from "@/lib/pipeline/scorer";
import { createSedarPlusSource } from "@/lib/pipeline/sources/sedar-plus";
import type {
  DiscoveredRelease,
  ExchangeCode,
  ExtractedMarketingEngagement,
  ExtractionResult,
  NewsSource,
  PipelineError,
  PipelineRunSummary,
} from "@/lib/pipeline/types";

// Per-run hard ceilings to keep cron well within Vercel's 5-minute budget.
// Processing is sequential so each release gets the full LLM/scrape time.
const DEFAULT_MAX_RELEASES_PER_RUN = 12;
// How far back the source should look. The cron fires twice each morning,
// so 36h covers overnight + early-morning + same-day pre-market releases.
const DEFAULT_LOOKBACK_HOURS = 36;

export interface RunPipelineOptions {
  sources?: NewsSource[];
  maxReleases?: number;
  lookbackHours?: number;
  /** Optional override (mainly for tests). Defaults to the service-role client. */
  client?: SupabaseClient;
}

export async function runDigestPipeline(
  options: RunPipelineOptions = {},
): Promise<PipelineRunSummary> {
  const startedAt = new Date();
  const sources = options.sources ?? [createSedarPlusSource()];
  const maxReleases = options.maxReleases ?? DEFAULT_MAX_RELEASES_PER_RUN;
  const lookbackHours = options.lookbackHours ?? DEFAULT_LOOKBACK_HOURS;
  const client = options.client ?? createSupabaseServiceRoleClient();

  const since = new Date(Date.now() - lookbackHours * 60 * 60 * 1000);
  const errors: PipelineError[] = [];

  // -------------------------------------------------------------------------
  // 1. Discover
  // -------------------------------------------------------------------------
  const discovered: DiscoveredRelease[] = [];
  for (const source of sources) {
    try {
      const items = await source.discover(since);
      discovered.push(...items);
    } catch (err) {
      errors.push({
        stage: "discover",
        message: `[${source.id}] ${errMsg(err)}`,
      });
    }
  }

  // De-dup discovered URLs across sources.
  const uniqueByUrl = new Map<string, DiscoveredRelease>();
  for (const r of discovered) {
    if (!uniqueByUrl.has(r.url)) uniqueByUrl.set(r.url, r);
  }

  // -------------------------------------------------------------------------
  // 2. Filter to URLs we haven't processed before.
  // -------------------------------------------------------------------------
  const candidateUrls = Array.from(uniqueByUrl.keys());
  const seenUrls = await fetchSeenUrls(client, candidateUrls);
  const newReleases = candidateUrls
    .filter((u) => !seenUrls.has(u))
    .map((u) => uniqueByUrl.get(u)!)
    .slice(0, maxReleases);

  // -------------------------------------------------------------------------
  // 3. Process each new release sequentially.
  // -------------------------------------------------------------------------
  const prices = await loadMetalPrices(client);
  let scrapedCount = 0;
  let parsedCount = 0;
  let interceptCount = 0;
  let marketingCount = 0;

  for (const release of newReleases) {
    try {
      const scraped = await scrapeRelease(release.url);
      scrapedCount += 1;

      const extraction = await extractIntercepts({
        url: release.url,
        title: release.title,
        text: scraped.text,
      });

      const company = await resolveCompany(client, release, extraction);
      if (!company) {
        errors.push({
          stage: "store",
          url: release.url,
          message: "Could not resolve issuer; release skipped.",
        });
        continue;
      }

      const inserted = await persistRelease({
        client,
        release,
        scrapedText: scraped.text,
        extraction,
        companyId: company.id,
        marketCapCad: company.marketCapCad,
        prices,
      });

      parsedCount += 1;
      interceptCount += inserted.intercepts;
      if (inserted.marketingEngagement) marketingCount += 1;
    } catch (err) {
      errors.push({
        stage: "scrape",
        url: release.url,
        message: errMsg(err),
      });
    }
  }

  return {
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    source: sources.map((s) => s.id).join(","),
    discovered: uniqueByUrl.size,
    newReleases: newReleases.length,
    scraped: scrapedCount,
    parsed: parsedCount,
    intercepts: interceptCount,
    marketingEngagements: marketingCount,
    errors,
  };
}

// ===========================================================================
// Helpers (DB-bound)
// ===========================================================================

async function fetchSeenUrls(
  client: SupabaseClient,
  urls: string[],
): Promise<Set<string>> {
  if (urls.length === 0) return new Set();
  const { data, error } = await client
    .from("press_releases")
    .select("sedar_url")
    .in("sedar_url", urls);
  if (error) throw error;
  return new Set((data ?? []).map((r) => String(r.sedar_url)));
}

interface ResolvedCompany {
  id: string;
  marketCapCad: number | null;
}

async function resolveCompany(
  client: SupabaseClient,
  release: DiscoveredRelease,
  extraction: ExtractionResult,
): Promise<ResolvedCompany | null> {
  const ticker = extraction.issuer.ticker ?? release.tickerHint ?? null;
  const exchange = extraction.issuer.exchange ?? release.exchangeHint ?? null;
  const name = extraction.issuer.name ?? release.issuerName ?? null;

  // Primary lookup: unique (exchange, ticker).
  if (ticker && exchange) {
    const existing = await selectCompany(client, { ticker, exchange });
    if (existing) return existing;
  }

  // Secondary lookup: case-insensitive name match.
  if (name) {
    const { data, error } = await client
      .from("companies")
      .select("id, market_cap_cad, ticker, exchange")
      .ilike("name", name)
      .limit(1);
    if (error) throw error;
    const row = (data ?? [])[0];
    if (row) {
      return {
        id: String(row.id),
        marketCapCad: row.market_cap_cad as number | null,
      };
    }
  }

  // Create a new record only if we have ticker + exchange + name.
  if (!(ticker && exchange && name)) return null;

  const insert = {
    ticker,
    exchange: exchange satisfies ExchangeCode,
    name,
  };
  const { data, error } = await client
    .from("companies")
    .insert(insert)
    .select("id, market_cap_cad")
    .single();
  if (error) {
    // Race condition with a parallel insert: try to read it back.
    const recovered = await selectCompany(client, { ticker, exchange });
    if (recovered) return recovered;
    throw error;
  }
  return {
    id: String(data.id),
    marketCapCad: data.market_cap_cad as number | null,
  };
}

async function selectCompany(
  client: SupabaseClient,
  args: { ticker: string; exchange: ExchangeCode },
): Promise<ResolvedCompany | null> {
  const { data, error } = await client
    .from("companies")
    .select("id, market_cap_cad")
    .eq("ticker", args.ticker)
    .eq("exchange", args.exchange)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    id: String(data.id),
    marketCapCad: data.market_cap_cad as number | null,
  };
}

interface PersistArgs {
  client: SupabaseClient;
  release: DiscoveredRelease;
  scrapedText: string;
  extraction: ExtractionResult;
  companyId: string;
  marketCapCad: number | null;
  prices: Record<string, { commodity: string; priceUsd: number; unit: "oz" | "lb" | "tonne" }>;
}

interface PersistResult {
  intercepts: number;
  marketingEngagement: boolean;
}

async function persistRelease(args: PersistArgs): Promise<PersistResult> {
  const {
    client,
    release,
    scrapedText,
    extraction,
    companyId,
    marketCapCad,
    prices,
  } = args;

  const status = extraction.hasDrillResults ? "parsed" : "no_intercepts";
  const needsReview = extraction.intercepts.some((i) => i.confidence < 0.6);
  const hasEngagement = extraction.marketingEngagement !== null;

  // Step 1: insert the press-release row first. We'll flip the promotion flag
  // in a follow-up update once we know whether any active engagements exist
  // for this issuer (including the one this release may be announcing).
  const { data: releaseRow, error: releaseErr } = await client
    .from("press_releases")
    .insert({
      company_id: companyId,
      sedar_url: release.url,
      title: release.title,
      published_at: release.publishedAt.toISOString(),
      raw_text: scrapedText,
      parse_status: needsReview ? "needs_review" : status,
      parsed_at: new Date().toISOString(),
      has_drill_results: extraction.hasDrillResults,
      is_marketing_disclosure: hasEngagement,
    })
    .select("id")
    .single();
  if (releaseErr) throw releaseErr;
  const pressReleaseId = String(releaseRow.id);

  // Step 2: persist the marketing engagement (if any). Must happen before the
  // active-promotion check so the engagement disclosed in this release also
  // counts toward the flag on its own intercept rows.
  if (extraction.marketingEngagement) {
    await insertMarketingEngagement({
      client,
      pressReleaseId,
      companyId,
      releasePublishedAt: release.publishedAt,
      engagement: extraction.marketingEngagement,
    });
  }

  // Step 3: compute whether the issuer is currently under promotion as of
  // the release date (cheap single query against marketing_engagements).
  const underActivePromotion = await isCompanyUnderActivePromotion({
    client,
    companyId,
    asOf: release.publishedAt,
  });

  if (underActivePromotion) {
    const { error: flagErr } = await client
      .from("press_releases")
      .update({ under_active_promotion: true })
      .eq("id", pressReleaseId);
    if (flagErr) throw flagErr;
  }

  if (!extraction.hasDrillResults || extraction.intercepts.length === 0) {
    return { intercepts: 0, marketingEngagement: hasEngagement };
  }

  const scored: ScoredIntercept[] = scoreIntercepts(extraction.intercepts, {
    prices,
    marketCapCad,
  });

  const rows = scored.map((s) => ({
    press_release_id: pressReleaseId,
    company_id: companyId,
    hole_id: s.holeId,
    project_name: s.projectName,
    from_m: s.fromMeters,
    to_m: s.toMeters,
    width_m: s.widthMeters,
    true_width_m: s.trueWidthMeters,
    commodity: s.commodity,
    grade: s.grade,
    grade_unit: s.gradeUnit,
    au_eq_g_t: s.auEqGramsPerTonne,
    grade_x_width: s.gradeXWidth,
    confidence: s.confidence,
    needs_review: s.confidence < 0.6,
    intercept_published_at: release.publishedAt.toISOString(),
    ore_score: s.oreScore,
    under_active_promotion: underActivePromotion,
  }));

  const { error: insertErr } = await client.from("drill_intercepts").insert(rows);
  if (insertErr) throw insertErr;

  return { intercepts: rows.length, marketingEngagement: hasEngagement };
}

// ===========================================================================
// Marketing engagement helpers
// ===========================================================================

async function insertMarketingEngagement(args: {
  client: SupabaseClient;
  pressReleaseId: string;
  companyId: string;
  releasePublishedAt: Date;
  engagement: ExtractedMarketingEngagement;
}): Promise<void> {
  const { client, pressReleaseId, companyId, releasePublishedAt, engagement } =
    args;

  // Fall back to the release date if the LLM didn't pin down a start date.
  // Releases usually say "effective immediately" — same thing in practice.
  const startsOn =
    engagement.startsOn ?? releasePublishedAt.toISOString().slice(0, 10);

  // If an end date wasn't disclosed but a term was, compute it so
  // "currently under promotion" checks stay cheap.
  const endsOn =
    engagement.endsOn ??
    (engagement.termMonths != null
      ? addMonthsIso(startsOn, engagement.termMonths)
      : null);

  const { error } = await client.from("marketing_engagements").insert({
    press_release_id: pressReleaseId,
    company_id: companyId,
    firm_name: engagement.firmName,
    firm_normalized: normalizeFirmName(engagement.firmName),
    term_months: engagement.termMonths,
    total_value_cad: engagement.totalValueCad,
    payment_form: engagement.paymentForm,
    scope: engagement.scope,
    starts_on: startsOn,
    ends_on: endsOn,
    excerpt: engagement.excerpt,
  });
  if (error) throw error;
}

async function isCompanyUnderActivePromotion(args: {
  client: SupabaseClient;
  companyId: string;
  asOf: Date;
}): Promise<boolean> {
  const asOfIso = args.asOf.toISOString().slice(0, 10);

  // "Active" = ends_on is missing or in the future, AND starts_on is missing
  // or in the past, relative to the release's publish date. We run this as a
  // single count query to keep the hot path fast.
  const { count, error } = await args.client
    .from("marketing_engagements")
    .select("id", { count: "exact", head: true })
    .eq("company_id", args.companyId)
    .or(`ends_on.is.null,ends_on.gte.${asOfIso}`)
    .or(`starts_on.is.null,starts_on.lte.${asOfIso}`);
  if (error) throw error;
  return (count ?? 0) > 0;
}

function addMonthsIso(isoDate: string, months: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

function errMsg(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
