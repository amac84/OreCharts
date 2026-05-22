import type { SupabaseClient } from "@supabase/supabase-js";
import { render } from "@react-email/render";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service";
import { sendEmail } from "@/lib/email/resend";
import { buildUnsubscribeUrl } from "@/lib/email/tokens";
import { DailyDigest } from "@/emails/DailyDigest";
import { getEmailEnv } from "@/lib/env";
import type { LeaderboardRow } from "@/lib/leaderboard";
import { formatExchange, commoditySymbol } from "@/lib/format";

// =============================================================================
// Digest run orchestrator
// =============================================================================
//
// Flow (invoked from the Vercel cron):
//
//   1. Load all opted-in recipients (email_preferences.daily_digest_enabled).
//   2. For each recipient:
//      a. Find watchlist-matching intercepts posted since last_digest_sent_at
//         (or the last 36 hours if null).
//      b. Skip if no matches — no empty emails.
//      c. Render the digest template to HTML.
//      d. Send via Resend with RFC 8058 one-click unsubscribe headers.
//      e. Bump last_digest_sent_at on success.
//
// Errors are per-user: one bad send doesn't abort the run.

// Look-back window used for users with no prior digest.
const DEFAULT_LOOKBACK_HOURS = 36;
// Cap intercepts per email so a noisy day doesn't send a 200-row wall.
const MAX_ROWS_PER_EMAIL = 25;

export interface DigestRunSummary {
  startedAt: string;
  finishedAt: string;
  recipients: number;
  skippedNoResults: number;
  sent: number;
  failures: Array<{ userId: string; message: string }>;
}

interface Recipient {
  user_id: string;
  email: string;
  last_digest_sent_at: string | null;
}

export async function runDailyDigest(options?: {
  client?: SupabaseClient;
}): Promise<DigestRunSummary> {
  const startedAt = new Date();
  const client = options?.client ?? createSupabaseServiceRoleClient();

  const recipients = await loadOptedInRecipients(client);
  const env = getEmailEnv();
  const siteUrl = env.siteUrl.replace(/\/$/, "");

  let sent = 0;
  let skippedNoResults = 0;
  const failures: DigestRunSummary["failures"] = [];

  for (const recipient of recipients) {
    try {
      const since = recipient.last_digest_sent_at
        ? new Date(recipient.last_digest_sent_at)
        : new Date(Date.now() - DEFAULT_LOOKBACK_HOURS * 60 * 60 * 1000);

      const { rows, companyCount } = await loadUserDigestRows({
        client,
        userId: recipient.user_id,
        since,
      });

      if (rows.length === 0) {
        skippedNoResults += 1;
        continue;
      }

      const unsubscribeUrl = buildUnsubscribeUrl(recipient.user_id);
      const settingsUrl = `${siteUrl}/settings`;

      const subject = buildSubject(rows);
      const html = await render(
        DailyDigest({
          siteUrl,
          preheader: buildPreheader(rows, companyCount),
          companyCount,
          rows,
          unsubscribeUrl,
          settingsUrl,
        }),
      );
      const text = renderPlainText({
        rows,
        companyCount,
        unsubscribeUrl,
        siteUrl,
      });

      await sendEmail({
        to: recipient.email,
        subject,
        html,
        text,
        listUnsubscribeUrl: unsubscribeUrl,
      });

      const { error: updateErr } = await client
        .from("email_preferences")
        .update({ last_digest_sent_at: new Date().toISOString() })
        .eq("user_id", recipient.user_id);
      if (updateErr) {
        // The email already went out; log but don't abort. We accept the risk
        // of a duplicate send on the next run over a silent failure here.
        console.error(
          "digest: failed to update last_digest_sent_at",
          recipient.user_id,
          updateErr,
        );
      }

      sent += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failures.push({ userId: recipient.user_id, message });
      console.error("digest: send failed", recipient.user_id, message);
    }
  }

  return {
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    recipients: recipients.length,
    skippedNoResults,
    sent,
    failures,
  };
}

// =============================================================================
// Data loading
// =============================================================================

async function loadOptedInRecipients(
  client: SupabaseClient,
): Promise<Recipient[]> {
  const { data, error } = await client
    .from("email_preferences")
    .select("user_id, email, last_digest_sent_at")
    .eq("daily_digest_enabled", true);
  if (error) throw error;
  return (data ?? []).map((r) => ({
    user_id: String(r.user_id),
    email: String(r.email),
    last_digest_sent_at: (r.last_digest_sent_at as string | null) ?? null,
  }));
}

interface UserDigestData {
  rows: LeaderboardRow[];
  companyCount: number;
}

async function loadUserDigestRows(args: {
  client: SupabaseClient;
  userId: string;
  since: Date;
}): Promise<UserDigestData> {
  const { client, userId, since } = args;

  // 1. User's watchlist (company_ids).
  const { data: watchRows, error: watchErr } = await client
    .from("watchlists")
    .select("company_id")
    .eq("user_id", userId);
  if (watchErr) throw watchErr;
  const companyIds = (watchRows ?? []).map((r) => String(r.company_id));
  if (companyIds.length === 0) return { rows: [], companyCount: 0 };

  // 2. Leaderboard view filtered to watched companies + publish window.
  const { data, error } = await client
    .from("leaderboard_intercepts")
    .select("*")
    .in("company_id", companyIds)
    .gte("intercept_published_at", since.toISOString())
    .order("ore_score", { ascending: false })
    .order("au_eq_g_t", { ascending: false })
    .limit(MAX_ROWS_PER_EMAIL);
  if (error) throw error;

  const rows = (data ?? []) as unknown as LeaderboardRow[];
  const distinctCompanies = new Set(rows.map((r) => r.company_id));
  return { rows, companyCount: distinctCompanies.size };
}

// =============================================================================
// Subject / preheader / plaintext helpers
// =============================================================================

function buildSubject(rows: LeaderboardRow[]): string {
  if (rows.length === 0) return "OreCharts: your watchlist digest";
  const top = rows[0];
  const score = Math.round(top.ore_score);
  const ticker = `${formatExchange(top.company_exchange)}:${top.company_ticker}`;
  if (rows.length === 1) {
    return `OreCharts: ${ticker} drill result (Score ${score})`;
  }
  return `OreCharts: ${rows.length} drill results from your watchlist — ${ticker} at ${score}`;
}

function buildPreheader(rows: LeaderboardRow[], companyCount: number): string {
  const top = rows[0];
  if (!top) return "";
  return `${rows.length} new ${rows.length === 1 ? "result" : "results"} from ${companyCount} ${companyCount === 1 ? "company" : "companies"} · Top: ${top.company_ticker} (${commoditySymbol(top.commodity)}) ${Math.round(top.ore_score)}`;
}

function renderPlainText(args: {
  rows: LeaderboardRow[];
  companyCount: number;
  unsubscribeUrl: string;
  siteUrl: string;
}): string {
  const { rows, companyCount, unsubscribeUrl, siteUrl } = args;
  const lines: string[] = [];
  lines.push("OreCharts — drill results from your watchlist");
  lines.push(
    `${rows.length} ${rows.length === 1 ? "release" : "releases"} from ${companyCount} ${companyCount === 1 ? "company" : "companies"}.`,
  );
  lines.push("");
  for (const r of rows) {
    lines.push(
      `[${Math.round(r.ore_score)}] ${r.company_name} (${formatExchange(r.company_exchange)}:${r.company_ticker})`,
    );
    lines.push(
      `    ${r.grade} ${r.grade_unit} ${commoditySymbol(r.commodity)} over ${r.width_m} m`,
    );
    lines.push(`    ${r.release_url}`);
    lines.push("");
  }
  lines.push(`Open OreCharts: ${siteUrl}`);
  lines.push(`Unsubscribe: ${unsubscribeUrl}`);
  return lines.join("\n");
}
