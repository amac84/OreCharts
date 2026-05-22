import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service";
import { runExitEngine } from "@/lib/funds/exit-engine";
import { runNavJob } from "@/lib/funds/nav";

// End-of-day fund cron.
// Runs after the TSX close: evaluates exit rules against today's prices,
// emits close rows (executed-at-close or pending_close for next-open fills),
// then snapshots each fund's NAV + benchmark levels.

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
    const exit = await runExitEngine({ client });
    const nav = await runNavJob({ client });
    return NextResponse.json({ ok: true, exit, nav });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("fund_eod_cron_failed", message);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
