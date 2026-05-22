/**
 * Trigger the morning digest cron locally.
 *
 * PowerShell does NOT load `.env.local` into `$env:CRON_SECRET`, so
 *   curl.exe -H "Authorization: Bearer $env:CRON_SECRET" ...
 * often sends an empty bearer token while Next.js reads the real secret from
 * `.env.local` — resulting in 401 unauthorized.
 *
 * This script loads `.env.local` via tsx's `--env-file` flag (same as
 * `pipeline:scrape`) and calls the route with the correct header.
 *
 * Usage:
 *   npm run cron:digest
 *
 * Optional in `.env.local`:
 *   CRON_BASE_URL=http://localhost:3001
 *
 * If you see HTML or a 404 from another app name, something else is bound to
 * that port — set CRON_BASE_URL to match the OreCharts dev server URL, or run
 *   npm run dev:3010
 * and use CRON_BASE_URL=http://localhost:3010
 */

import { getServerEnv } from "../src/lib/env";

function looksLikeHtml(body: string): boolean {
  const t = body.trimStart().toLowerCase();
  return t.startsWith("<!doctype") || t.startsWith("<html");
}

function summarizeBody(body: string, max = 800): string {
  const trimmed = body.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max)}… [truncated, ${trimmed.length} chars total]`;
}

async function main(): Promise<void> {
  const base =
    process.env.CRON_BASE_URL?.replace(/\/$/, "") ?? "http://localhost:3000";
  const env = getServerEnv();
  const url = `${base}/api/cron/digest`;

  console.log(`Calling ${url}`);
  console.log(
    "Waiting for HTTP response — the dev server runs the full digest pipeline " +
      "(discover / scrape / LLM) before replying, so this can take several minutes.",
  );

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${env.cronSecret}` },
  });
  const text = await res.text();
  const ct = res.headers.get("content-type") ?? "";

  if (ct.includes("text/html") || looksLikeHtml(text)) {
    console.error(
      "\nThis response looks like HTML, not the OreCharts cron JSON. " +
        "Another app is probably listening on this port.\n" +
        `- Confirmed target: ${url}\n` +
        "- Fix: stop the other dev server, or run OreCharts on a free port " +
        "(`npm run dev:3010`) and set CRON_BASE_URL to match.\n",
    );
    console.error("Body preview:\n", summarizeBody(text));
    process.exit(1);
  }

  if (!res.ok) {
    console.error(res.status, summarizeBody(text));
    process.exit(1);
  }

  try {
    console.log(JSON.stringify(JSON.parse(text), null, 2));
  } catch {
    console.log(res.status, summarizeBody(text));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
