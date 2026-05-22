import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { runDailyDigest } from "@/lib/email/digest";

// Daily digest email cron.
//
// Configured to fire once each morning AFTER the scraping/extraction cron has
// run (see vercel.json). Iterates through opted-in users and sends a per-user
// digest of new drill results from companies they're watching.
//
// Authentication: same bearer-secret pattern as the data pipeline cron.

export const dynamic = "force-dynamic";
export const maxDuration = 300;
export const runtime = "nodejs";

export async function GET(request: Request) {
  const env = getServerEnv();
  const auth = request.headers.get("authorization");

  if (auth !== `Bearer ${env.cronSecret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const summary = await runDailyDigest();
    return NextResponse.json({ ok: true, ...summary });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("email_digest_cron_failed", message);
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500 },
    );
  }
}
