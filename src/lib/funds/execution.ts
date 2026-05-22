import type { SupabaseClient } from "@supabase/supabase-js";
import { getBarAfter } from "@/lib/funds/price-cache";
import type { ExchangeCode } from "@/lib/pipeline/types";

// Execution engine.
//
// Fills pending_open and pending_close trades using the OPEN price of the
// next trading day strictly after the row's queued_at date. This is the
// critical credibility mechanism — the fund can never game entry prices
// because the queue timestamp is immutable and the fill price is derived
// mechanically from the next official open.
//
// If the ticker didn't trade on any day within the lookahead window
// (delisted, halted, data gap), the row is flipped to 'cancelled' rather
// than left indefinitely pending.

export interface ExecutionSummary {
  processedAt: string;
  opens: FillSummary;
  closes: FillSummary;
}

export interface FillSummary {
  attempted: number;
  executed: number;
  cancelled: number;
  skipped: number;
  errors: string[];
}

interface PendingRow {
  id: string;
  fund_id: string;
  company_id: string;
  shares: number;
  queued_at: string;
  status: "pending_open" | "pending_close";
  ticker: string;
  exchange: ExchangeCode;
}

export async function runExecutionEngine(args: {
  client: SupabaseClient;
  asOf?: Date;
}): Promise<ExecutionSummary> {
  const { client } = args;
  const asOf = args.asOf ?? new Date();

  const pendingOpens = await fetchPending(client, "pending_open");
  const pendingCloses = await fetchPending(client, "pending_close");

  const opens = await fillBatch(client, pendingOpens, asOf);
  const closes = await fillBatch(client, pendingCloses, asOf);

  return {
    processedAt: asOf.toISOString(),
    opens,
    closes,
  };
}

// ---------------------------------------------------------------------------
// Core fill routine
// ---------------------------------------------------------------------------

async function fillBatch(
  client: SupabaseClient,
  rows: PendingRow[],
  asOf: Date,
): Promise<FillSummary> {
  const summary: FillSummary = {
    attempted: rows.length,
    executed: 0,
    cancelled: 0,
    skipped: 0,
    errors: [],
  };

  for (const row of rows) {
    try {
      const queuedDate = row.queued_at.slice(0, 10);

      // Wait until at least one trading day has elapsed after the queue
      // date. If the queue was this morning, we don't attempt to fill
      // until tomorrow's open is available.
      const today = asOf.toISOString().slice(0, 10);
      if (queuedDate >= today) {
        summary.skipped += 1;
        continue;
      }

      const bar = await getBarAfter({
        client,
        request: {
          companyId: row.company_id,
          ticker: row.ticker,
          exchange: row.exchange,
        },
        afterDate: queuedDate,
      });

      if (!bar || bar.open == null || bar.open <= 0) {
        // Lookahead window was up to 14 days — if nothing, cancel.
        // Check how old the queue is: only cancel if > 10 days old to
        // avoid cancelling rows that are simply waiting for the market
        // to open tomorrow.
        const daysOld = ageInDays(row.queued_at, asOf);
        if (daysOld >= 10) {
          await cancelTrade(client, row.id);
          summary.cancelled += 1;
        } else {
          summary.skipped += 1;
        }
        continue;
      }

      await fillTrade(client, row, bar.date, bar.open);
      summary.executed += 1;
    } catch (err) {
      summary.errors.push(`${row.id}: ${errMsg(err)}`);
    }
  }

  return summary;
}

async function fetchPending(
  client: SupabaseClient,
  status: "pending_open" | "pending_close",
): Promise<PendingRow[]> {
  const { data, error } = await client
    .from("fund_trades")
    .select(
      `
        id, fund_id, company_id, shares, queued_at, status,
        companies!inner ( ticker, exchange )
      `,
    )
    .eq("status", status)
    .order("queued_at", { ascending: true });
  if (error) throw error;

  type Row = {
    id: string;
    fund_id: string;
    company_id: string;
    shares: number | string;
    queued_at: string;
    status: "pending_open" | "pending_close";
    companies:
      | { ticker: string; exchange: ExchangeCode }
      | Array<{ ticker: string; exchange: ExchangeCode }>
      | null;
  };

  return (data as unknown as Row[]).map((r) => {
    const c = Array.isArray(r.companies) ? r.companies[0] : r.companies;
    return {
      id: r.id,
      fund_id: r.fund_id,
      company_id: r.company_id,
      shares: Number(r.shares),
      queued_at: r.queued_at,
      status: r.status,
      ticker: c?.ticker ?? "",
      exchange: c?.exchange ?? "TSXV",
    };
  });
}

async function fillTrade(
  client: SupabaseClient,
  row: PendingRow,
  executedOn: string,
  price: number,
): Promise<void> {
  const notional = round2(row.shares * price);
  const { error } = await client
    .from("fund_trades")
    .update({
      price,
      notional_cad: notional,
      status: "executed",
      executed_on: executedOn,
    })
    .eq("id", row.id)
    .eq("status", row.status);
  if (error) throw error;
}

async function cancelTrade(client: SupabaseClient, id: string): Promise<void> {
  const { error } = await client
    .from("fund_trades")
    .update({ status: "cancelled" })
    .eq("id", id)
    .in("status", ["pending_open", "pending_close"]);
  if (error) throw error;
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function ageInDays(iso: string, asOf: Date): number {
  const t = new Date(iso).getTime();
  return Math.floor((asOf.getTime() - t) / (24 * 60 * 60 * 1000));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
