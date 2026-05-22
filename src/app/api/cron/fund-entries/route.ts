import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service";
import { runEntryEngine } from "@/lib/funds/entry-engine";

// Fund entry queueing cron.
// Runs daily on weekdays shortly after the digest pipeline so fresh
// drill_intercepts from the morning's news are eligible for same-day
// queueing. Actual fills happen the following morning via the execution
// endpoint.

export const dynamic = "force-dynamic";
export const maxDuration = 300;
export const runtime = "nodejs";

export async function GET(request: Request) {
  const env = getServerEnv();
  if (request.headers.get("authorization") !== `Bearer ${env.cronSecret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const client = createSupabaseServiceRoleClient();
    const summary = await runEntryEngine({ client });
    return NextResponse.json({ ok: true, ...summary });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("fund_entries_cron_failed", message);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
