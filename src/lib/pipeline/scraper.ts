import { getFirecrawl } from "@/lib/pipeline/firecrawl";
import type { ScrapedRelease } from "@/lib/pipeline/types";

// Press release pages range from a few hundred bytes (light HTML wrappers)
// to several thousand words. We cap raw text at ~80 KB to keep LLM prompts
// well under the gpt-4o-mini context window even with prompt overhead.
const MAX_RAW_TEXT_CHARS = 80_000;

export async function scrapeRelease(url: string): Promise<ScrapedRelease> {
  const firecrawl = getFirecrawl();

  const doc = await firecrawl.scrape(url, {
    formats: ["markdown"],
    onlyMainContent: true,
    timeout: 60_000,
  });

  const markdown = (doc.markdown ?? "").trim();
  if (!markdown) {
    throw new Error(`Firecrawl returned empty markdown for ${url}`);
  }

  return {
    url,
    text: markdown.length > MAX_RAW_TEXT_CHARS
      ? markdown.slice(0, MAX_RAW_TEXT_CHARS)
      : markdown,
    scrapedAt: new Date(),
  };
}
