import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { runDigestPipeline } from "@/lib/pipeline/pipeline";

// Morning digest cron entry point.
// Configured in vercel.json to fire twice each morning (~6am and ~8am ET).
//
// Auth: Vercel cron sends `Authorization: Bearer <CRON_SECRET>`.
// The handler discovers candidate news releases, scrapes new ones, runs the
// LLM intercept extractor, scores results, and stores everything.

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
    const summary = await runDigestPipeline();
    return NextResponse.json({ ok: true, ...summary });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("digest_cron_failed", message);
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500 },
    );
  }
}
