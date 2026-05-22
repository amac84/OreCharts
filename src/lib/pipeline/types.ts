// Shared contracts for the OreCharts data pipeline.
//
// The pipeline is intentionally split into named stages so each one is
// independently testable and replaceable:
//
//   discover -> scrape -> extract -> score -> store
//
// A "discovery" yields candidate releases (URL + headline metadata).
// A "scrape" turns a URL into clean text. An "extract" turns text into
// structured drill intercepts. A "score" attaches AuEq + OreScore. The
// orchestrator persists results.

import type { GradeUnit } from "@/lib/au-eq";

export type ExchangeCode = "TSX" | "TSXV" | "CSE";

export interface DiscoveredRelease {
  /** Permanent URL of the news release. Used as the dedup key. */
  url: string;
  title: string;
  publishedAt: Date;
  /** Best-effort issuer name as given by the source listing. */
  issuerName: string;
  /** Optional ticker hint if the source provided one. */
  tickerHint?: string;
  /** Optional exchange hint if the source provided one. */
  exchangeHint?: ExchangeCode;
}

export interface NewsSource {
  /** Stable identifier used in logs / DB rows. */
  readonly id: string;
  /**
   * Return all news releases the source observed since `since`. Implementations
   * should be idempotent — the orchestrator dedupes by URL before scraping.
   */
  discover(since: Date): Promise<DiscoveredRelease[]>;
}

export interface ScrapedRelease {
  url: string;
  /** Clean Markdown extracted from the press release page. */
  text: string;
  scrapedAt: Date;
}

export interface ExtractedIntercept {
  holeId: string | null;
  projectName: string | null;
  fromMeters: number | null;
  toMeters: number | null;
  widthMeters: number;
  trueWidthMeters: number | null;
  commodity: string;
  grade: number;
  gradeUnit: GradeUnit;
  /** 0–1 confidence reported by the LLM. */
  confidence: number;
}

export interface ExtractedIssuer {
  name: string | null;
  ticker: string | null;
  exchange: ExchangeCode | null;
}

export type EngagementScope =
  | "ir"
  | "marketing"
  | "social_media"
  | "newsletter"
  | "mixed"
  | "other";

export type EngagementPaymentForm =
  | "cash"
  | "shares"
  | "options"
  | "mixed"
  | "other";

export interface ExtractedMarketingEngagement {
  /** Full legal name of the firm being engaged, as stated in the release. */
  firmName: string;
  scope: EngagementScope;
  paymentForm: EngagementPaymentForm;
  /** Contract value in CAD if stated. Issuers sometimes disclose USD — the LLM converts at ~1.35 when the release doesn't give a currency. */
  totalValueCad: number | null;
  termMonths: number | null;
  /** ISO-8601 date (YYYY-MM-DD). Null when the release doesn't state a start date. */
  startsOn: string | null;
  endsOn: string | null;
  /** Verbatim excerpt describing the engagement so reviewers can audit extraction. */
  excerpt: string;
}

export interface ExtractionResult {
  /** Issuer info parsed out of the release header (more reliable than wire titles). */
  issuer: ExtractedIssuer;
  /** True if the press release contained any actionable drill data. */
  hasDrillResults: boolean;
  intercepts: ExtractedIntercept[];
  /**
   * Hard marketing / IR engagement disclosure, if this release contains one.
   * Null for everything else. Completely independent of `hasDrillResults` —
   * a single release can announce both a drill program and an IR contract.
   * See docs/decisions.md row 17 (hard disclosures only, no tone scoring).
   */
  marketingEngagement: ExtractedMarketingEngagement | null;
  /** Free-form notes from the LLM (e.g. why nothing was extracted). */
  notes: string | null;
}

export interface PipelineRunSummary {
  startedAt: string;
  finishedAt: string;
  source: string;
  discovered: number;
  newReleases: number;
  scraped: number;
  parsed: number;
  intercepts: number;
  /** Count of hard marketing / IR engagement disclosures captured this run. */
  marketingEngagements: number;
  errors: PipelineError[];
}

export interface PipelineError {
  stage: "discover" | "scrape" | "extract" | "score" | "store";
  url?: string;
  message: string;
}
