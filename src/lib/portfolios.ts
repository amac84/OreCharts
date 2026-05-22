"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUserId } from "@/lib/auth";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service";
import { fetchQuotes } from "@/lib/stock-data";
import type { ExchangeCode } from "@/lib/pipeline/types";

// Mock portfolios.
//
// Per the locked spec (decision #12), positions open at the current market
// price on the day they're added. No backdating. P&L is computed live from
// Yahoo quotes each time the portfolio detail page is rendered.

// =============================================================================
// Reads
// =============================================================================

export interface PortfolioSummary {
  id: string;
  name: string;
  created_at: string;
  position_count: number;
}

export interface PortfolioPosition {
  id: string;
  company_id: string;
  ticker: string;
  exchange: ExchangeCode;
  company_name: string;
  shares: number;
  buy_price: number;
  buy_date: string;
  created_at: string;
}

export interface PortfolioDetail {
  id: string;
  name: string;
  created_at: string;
  positions: PortfolioPosition[];
}

export async function getUserPortfolios(
  userId: string,
): Promise<PortfolioSummary[]> {
  const client = createSupabaseServiceRoleClient();
  const { data, error } = await client
    .from("mock_portfolios")
    .select(
      `
        id, name, created_at,
        mock_portfolio_positions!left ( id )
      `,
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("getUserPortfolios failed", error);
    return [];
  }
  type Row = {
    id: string;
    name: string;
    created_at: string;
    mock_portfolio_positions: Array<{ id: string }> | null;
  };
  return (data as unknown as Row[]).map((r) => ({
    id: r.id,
    name: r.name,
    created_at: r.created_at,
    position_count: r.mock_portfolio_positions?.length ?? 0,
  }));
}

/**
 * Fetch a portfolio + its positions, enforcing ownership against the
 * authenticated user. Returns null when the caller isn't the owner or the
 * portfolio doesn't exist, so callers can `notFound()` uniformly.
 */
export async function getPortfolio(
  userId: string,
  portfolioId: string,
): Promise<PortfolioDetail | null> {
  const client = createSupabaseServiceRoleClient();
  const { data, error } = await client
    .from("mock_portfolios")
    .select(
      `
        id, name, created_at, user_id,
        mock_portfolio_positions (
          id, shares, buy_price, buy_date, created_at,
          companies!inner ( id, ticker, exchange, name )
        )
      `,
    )
    .eq("id", portfolioId)
    .maybeSingle();
  if (error) {
    console.error("getPortfolio failed", error);
    return null;
  }
  if (!data) return null;

  type Row = {
    id: string;
    name: string;
    created_at: string;
    user_id: string;
    mock_portfolio_positions: Array<{
      id: string;
      shares: number;
      buy_price: number;
      buy_date: string;
      created_at: string;
      companies:
        | {
            id: string;
            ticker: string;
            exchange: ExchangeCode;
            name: string;
          }
        | {
            id: string;
            ticker: string;
            exchange: ExchangeCode;
            name: string;
          }[]
        | null;
    }> | null;
  };

  const row = data as unknown as Row;
  if (row.user_id !== userId) return null;

  const positions: PortfolioPosition[] = (row.mock_portfolio_positions ?? [])
    .map((p) => {
      const c = Array.isArray(p.companies) ? p.companies[0] : p.companies;
      if (!c) return null;
      return {
        id: p.id,
        company_id: c.id,
        ticker: c.ticker,
        exchange: c.exchange,
        company_name: c.name,
        shares: Number(p.shares),
        buy_price: Number(p.buy_price),
        buy_date: p.buy_date,
        created_at: p.created_at,
      };
    })
    .filter((v): v is PortfolioPosition => v != null)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

  return {
    id: row.id,
    name: row.name,
    created_at: row.created_at,
    positions,
  };
}

// =============================================================================
// Company lookup helpers
// =============================================================================

export async function searchCompaniesByTicker(
  query: string,
  limit = 8,
): Promise<Array<{
  id: string;
  ticker: string;
  exchange: ExchangeCode;
  name: string;
}>> {
  const trimmed = query.trim().toUpperCase();
  if (trimmed.length === 0) return [];
  const client = createSupabaseServiceRoleClient();
  const { data, error } = await client
    .from("companies")
    .select("id, ticker, exchange, name")
    .or(`ticker.ilike.${trimmed}%,name.ilike.%${trimmed}%`)
    .limit(limit);
  if (error) {
    console.error("searchCompaniesByTicker failed", error);
    return [];
  }
  return (data ?? []) as unknown as Array<{
    id: string;
    ticker: string;
    exchange: ExchangeCode;
    name: string;
  }>;
}

// =============================================================================
// Server Actions
// =============================================================================

export async function createPortfolioAction(
  name: string,
): Promise<{ id: string }> {
  const userId = await requireUserId();
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Portfolio name is required.");
  if (trimmed.length > 100) throw new Error("Portfolio name is too long.");

  const client = createSupabaseServiceRoleClient();
  const { data, error } = await client
    .from("mock_portfolios")
    .insert({ user_id: userId, name: trimmed })
    .select("id")
    .single();
  if (error) throw error;

  revalidatePath("/portfolios");
  return { id: String(data.id) };
}

export async function deletePortfolioAction(
  portfolioId: string,
): Promise<void> {
  const userId = await requireUserId();
  const client = createSupabaseServiceRoleClient();
  // Service role client bypasses RLS, so we MUST filter by user_id ourselves.
  const { error } = await client
    .from("mock_portfolios")
    .delete()
    .eq("id", portfolioId)
    .eq("user_id", userId);
  if (error) throw error;
  revalidatePath("/portfolios");
  redirect("/portfolios");
}

export async function addPositionAction(args: {
  portfolioId: string;
  ticker: string;
  exchange: ExchangeCode;
  shares: number;
}): Promise<void> {
  const userId = await requireUserId();

  const ticker = args.ticker.trim().toUpperCase();
  if (!ticker || !/^[A-Z0-9.\-]{1,10}$/.test(ticker)) {
    throw new Error("Enter a valid ticker symbol.");
  }
  if (!["TSX", "TSXV", "CSE"].includes(args.exchange)) {
    throw new Error("Select a valid exchange.");
  }
  if (!Number.isFinite(args.shares) || args.shares <= 0) {
    throw new Error("Shares must be a positive number.");
  }
  if (args.shares > 1_000_000_000) {
    throw new Error("Shares value is unrealistic.");
  }

  const client = createSupabaseServiceRoleClient();

  // 1. Ownership check on the portfolio.
  const { data: portfolio, error: portfolioErr } = await client
    .from("mock_portfolios")
    .select("id, user_id")
    .eq("id", args.portfolioId)
    .maybeSingle();
  if (portfolioErr) throw portfolioErr;
  if (!portfolio || portfolio.user_id !== userId) {
    throw new Error("Portfolio not found.");
  }

  // 2. Fetch the current quote. This doubles as ticker validation —
  // if Yahoo doesn't recognize the symbol we refuse to proceed.
  const [quote] = await fetchQuotes([{ ticker, exchange: args.exchange }]);
  if (!quote || quote.price == null || quote.price <= 0) {
    throw new Error(
      `Could not fetch a current price for ${args.exchange}:${ticker}. ` +
        `Double-check the ticker and exchange.`,
    );
  }

  // 3. Resolve or auto-create the company record so downstream features
  // (drill result linking, leaderboard) reference the same row.
  const companyId = await resolveOrCreateCompany(client, {
    ticker,
    exchange: args.exchange,
  });

  // 4. Insert the position.
  const today = new Date().toISOString().slice(0, 10);
  const { error: insertErr } = await client
    .from("mock_portfolio_positions")
    .insert({
      portfolio_id: args.portfolioId,
      company_id: companyId,
      shares: args.shares,
      buy_price: quote.price,
      buy_date: today,
    });
  if (insertErr) throw insertErr;

  revalidatePath(`/portfolios/${args.portfolioId}`);
}

// Look up a company by (ticker, exchange). If absent, create a minimal row
// using the ticker as a placeholder name. When the Phase-2 scraper later
// ingests a press release from this issuer, the resolveCompany path will
// reuse this same row and fill in its real name.
async function resolveOrCreateCompany(
  client: ReturnType<typeof createSupabaseServiceRoleClient>,
  args: { ticker: string; exchange: ExchangeCode },
): Promise<string> {
  const { data: existing, error: lookupErr } = await client
    .from("companies")
    .select("id")
    .eq("ticker", args.ticker)
    .eq("exchange", args.exchange)
    .maybeSingle();
  if (lookupErr) throw lookupErr;
  if (existing) return String(existing.id);

  const { data: inserted, error: insertErr } = await client
    .from("companies")
    .insert({
      ticker: args.ticker,
      exchange: args.exchange,
      name: args.ticker, // placeholder; replaced when a press release lands
    })
    .select("id")
    .single();
  if (insertErr) {
    // Race with a parallel resolveCompany path: try a re-select.
    const { data: retry } = await client
      .from("companies")
      .select("id")
      .eq("ticker", args.ticker)
      .eq("exchange", args.exchange)
      .maybeSingle();
    if (retry) return String(retry.id);
    throw insertErr;
  }
  return String(inserted.id);
}

export async function deletePositionAction(positionId: string): Promise<void> {
  const userId = await requireUserId();
  const client = createSupabaseServiceRoleClient();

  // Ownership check via a join: only delete if the position's portfolio
  // belongs to the authenticated user.
  const { data: position, error: lookupErr } = await client
    .from("mock_portfolio_positions")
    .select("id, portfolio_id, mock_portfolios!inner ( user_id )")
    .eq("id", positionId)
    .maybeSingle();
  if (lookupErr) throw lookupErr;
  const p = position as unknown as {
    portfolio_id: string;
    mock_portfolios: { user_id: string } | { user_id: string }[];
  } | null;
  if (!p) return;
  const owner = Array.isArray(p.mock_portfolios)
    ? p.mock_portfolios[0]?.user_id
    : p.mock_portfolios?.user_id;
  if (owner !== userId) return;

  const { error } = await client
    .from("mock_portfolio_positions")
    .delete()
    .eq("id", positionId);
  if (error) throw error;

  revalidatePath(`/portfolios/${p.portfolio_id}`);
}
