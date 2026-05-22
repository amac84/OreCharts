import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service";
import { runExecutionEngine } from "@/lib/funds/execution";

// Fund fill execution cron.
// Runs ~15 minutes after the TSX open on weekdays. Fills any pending_open
// and pending_close rows queued on a previous day at today's open price.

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
    const summary = await runExecutionEngine({ client });
    return NextResponse.json({ ok: true, ...summary });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("fund_execute_open_cron_failed", message);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
