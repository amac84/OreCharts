import { getFirecrawl } from "@/lib/pipeline/firecrawl";
import type { DiscoveredRelease, NewsSource } from "@/lib/pipeline/types";

// SEDAR+ doesn't expose a clean public news-release feed. The pragmatic
// substitute used here: search the wire services that distribute the SAME
// drill press releases that issuers file on SEDAR+ (Newsfile, GlobeNewswire,
// BusinessWire, TheNewswire, Stockwatch, Junior Mining Network).
//
// We dedupe by URL upstream, so a release that's both wire-distributed and
// SEDAR-filed only enters the database once. SEDAR+ direct-filing discovery
// can be added as a second `NewsSource` later without changing the pipeline
// orchestrator.

const TARGET_DOMAINS = [
  "newsfilecorp.com",
  "globenewswire.com",
  "businesswire.com",
  "thenewswire.com",
  "stockwatch.com",
  "juniorminingnetwork.com",
];

const QUERY_PHRASES = [
  '"drill results"',
  '"drill intercept"',
  '"intersects"',
  '"g/t Au"',
  '"g/t gold"',
  '"% Cu"',
];

const DEFAULT_RESULT_LIMIT = 50;

export interface SedarPlusSourceOptions {
  /** Override the per-call result cap. */
  limit?: number;
  /** Override the wire domains to search. */
  domains?: string[];
  /** Override the OR-joined query phrases. */
  queryPhrases?: string[];
}

export function createSedarPlusSource(
  options: SedarPlusSourceOptions = {},
): NewsSource {
  const domains = options.domains ?? TARGET_DOMAINS;
  const phrases = options.queryPhrases ?? QUERY_PHRASES;
  const limit = options.limit ?? DEFAULT_RESULT_LIMIT;

  const siteFilter = domains.map((d) => `site:${d}`).join(" OR ");
  const phraseFilter = phrases.join(" OR ");
  // Bias the search toward Canadian junior miners by including TSX-V hints.
  const query = `(${siteFilter}) (${phraseFilter}) ("TSXV" OR "TSX.V" OR "TSX-V" OR "CSE" OR "TSX:")`;

  return {
    id: "sedar-plus-wire-search",
    async discover(since: Date): Promise<DiscoveredRelease[]> {
      const firecrawl = getFirecrawl();
      const tbs = sinceToTbs(since);

      const result = await firecrawl.search(query, {
        sources: ["news"],
        limit,
        ...(tbs ? { tbs } : {}),
      });

      const items = result.news ?? [];
      const seen = new Set<string>();
      const releases: DiscoveredRelease[] = [];

      for (const item of items) {
        const url = pickUrl(item);
        if (!url || seen.has(url)) continue;
        seen.add(url);

        const title = pickTitle(item) ?? url;
        const publishedAt = pickPublishedAt(item) ?? new Date();
        const issuerName = guessIssuerFromTitle(title);

        releases.push({
          url,
          title,
          publishedAt,
          issuerName,
        });
      }

      return releases;
    },
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sinceToTbs(since: Date): string | undefined {
  const ageMs = Date.now() - since.getTime();
  const day = 24 * 60 * 60 * 1000;
  if (ageMs <= day) return "qdr:d";
  if (ageMs <= 7 * day) return "qdr:w";
  if (ageMs <= 31 * day) return "qdr:m";
  return undefined;
}

function pickUrl(item: unknown): string | null {
  if (!item || typeof item !== "object") return null;
  const obj = item as Record<string, unknown>;
  const candidates = [obj.url, obj.link, obj["sourceURL"], obj["source_url"]];
  for (const c of candidates) {
    if (typeof c === "string" && /^https?:\/\//i.test(c)) return c;
  }
  // Fall through to metadata-style nesting (Document type from scrapeOptions).
  const meta = obj.metadata as Record<string, unknown> | undefined;
  if (meta && typeof meta.sourceURL === "string") return meta.sourceURL;
  return null;
}

function pickTitle(item: unknown): string | null {
  if (!item || typeof item !== "object") return null;
  const obj = item as Record<string, unknown>;
  if (typeof obj.title === "string") return obj.title;
  const meta = obj.metadata as Record<string, unknown> | undefined;
  if (meta && typeof meta.title === "string") return meta.title;
  return null;
}

function pickPublishedAt(item: unknown): Date | null {
  if (!item || typeof item !== "object") return null;
  const obj = item as Record<string, unknown>;
  const candidates = [
    obj.publishedAt,
    obj.published_at,
    obj.publishedDate,
    obj.date,
  ];
  for (const c of candidates) {
    if (typeof c === "string" || typeof c === "number") {
      const d = new Date(c);
      if (!Number.isNaN(d.getTime())) return d;
    }
  }
  return null;
}

// Wire titles are usually formatted as "<Issuer Name> Reports/Announces/...
// Drill Results...". We pull everything before the first verb-like keyword.
const TITLE_VERB_REGEX = /\s+(reports?|announces?|intersects?|provides?|releases?|completes?|files?|drills?|encounters?|extends?|expands?)\b/i;

function guessIssuerFromTitle(title: string): string {
  const trimmed = title.trim();
  const match = trimmed.match(TITLE_VERB_REGEX);
  if (match && match.index !== undefined && match.index > 2) {
    return trimmed.slice(0, match.index).trim();
  }
  // Fallback: take the part before " - " or " | ".
  const sep = trimmed.search(/\s[-|]\s/);
  if (sep > 2) return trimmed.slice(0, sep).trim();
  return trimmed;
}
