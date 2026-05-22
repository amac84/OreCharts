/**
 * Local development utility for the data pipeline.
 *
 * Usage:
 *   npm run pipeline:scrape -- https://example.com/release.html
 *   npm run pipeline:discover -- 36
 *
 * `scrape` mode runs scrape -> extract -> score on a single URL and prints
 * the result without touching the database. Useful for tuning the LLM prompt
 * against known press releases.
 *
 * `discover` mode runs the SEDAR+ source for the given lookback (hours) and
 * prints the candidate URLs.
 */

import { scrapeRelease } from "../src/lib/pipeline/scraper";
import { extractIntercepts } from "../src/lib/pipeline/extractor";
import { scoreIntercepts } from "../src/lib/pipeline/scorer";
import { createSedarPlusSource } from "../src/lib/pipeline/sources/sedar-plus";
import type { MetalPriceMap } from "../src/lib/pipeline/scorer";

// Hard-coded fallback prices so the script works without a database.
const FALLBACK_PRICES: MetalPriceMap = {
  gold:      { commodity: "gold",      priceUsd: 2400, unit: "oz" },
  silver:    { commodity: "silver",    priceUsd:   30, unit: "oz" },
  copper:    { commodity: "copper",    priceUsd:  4.2, unit: "lb" },
  zinc:      { commodity: "zinc",      priceUsd:  1.3, unit: "lb" },
  lead:      { commodity: "lead",      priceUsd: 0.95, unit: "lb" },
  nickel:    { commodity: "nickel",    priceUsd:  8.0, unit: "lb" },
  uranium:   { commodity: "uranium",   priceUsd:   85, unit: "lb" },
  platinum:  { commodity: "platinum",  priceUsd:  950, unit: "oz" },
  palladium: { commodity: "palladium", priceUsd:  950, unit: "oz" },
  cobalt:    { commodity: "cobalt",    priceUsd:   15, unit: "lb" },
  lithium:   { commodity: "lithium",   priceUsd: 14000, unit: "tonne" },
};

async function scrapeMode(url: string): Promise<void> {
  console.log(`\n== Scraping ${url} ==\n`);
  const scraped = await scrapeRelease(url);
  console.log(`Scraped ${scraped.text.length} chars\n`);
  console.log("--- Preview ---");
  console.log(scraped.text.slice(0, 600));
  console.log("...\n");

  console.log("== Extracting intercepts ==");
  const extraction = await extractIntercepts({
    url,
    title: "(unknown)",
    text: scraped.text,
  });
  console.log(JSON.stringify(extraction, null, 2));

  if (!extraction.hasDrillResults) return;

  console.log("\n== Scoring (using fallback metal prices) ==");
  const scored = scoreIntercepts(extraction.intercepts, {
    prices: FALLBACK_PRICES,
    marketCapCad: 50_000_000,
  });
  console.log(JSON.stringify(scored, null, 2));
}

async function discoverMode(lookbackHours: number): Promise<void> {
  console.log(`\n== Discovering releases from last ${lookbackHours}h ==\n`);
  const since = new Date(Date.now() - lookbackHours * 60 * 60 * 1000);
  const source = createSedarPlusSource();
  const items = await source.discover(since);
  for (const r of items) {
    console.log(`- ${r.publishedAt.toISOString().slice(0, 10)}  ${r.issuerName}`);
    console.log(`  ${r.title}`);
    console.log(`  ${r.url}\n`);
  }
  console.log(`Total: ${items.length}`);
}

async function main(): Promise<void> {
  const [, , mode, arg] = process.argv;

  if (mode === "scrape") {
    if (!arg) {
      console.error("Usage: pipeline:scrape -- <url>");
      process.exit(1);
    }
    await scrapeMode(arg);
    return;
  }

  if (mode === "discover") {
    const hours = arg ? Number(arg) : 36;
    if (!Number.isFinite(hours) || hours <= 0) {
      console.error("Usage: pipeline:discover -- <lookback-hours>");
      process.exit(1);
    }
    await discoverMode(hours);
    return;
  }

  console.error(
    "Usage:\n" +
      "  npm run pipeline:scrape -- <url>\n" +
      "  npm run pipeline:discover -- [lookback-hours]\n",
  );
  process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
