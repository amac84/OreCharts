"use server";

import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/auth";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service";
import type { ExchangeCode } from "@/lib/pipeline/types";

// Watchlist = a many-to-many between users (Clerk ids) and companies.
// All reads/writes are brokered through the service-role client; the userId
// is always taken from the Clerk session and never trusted from client input.

export interface WatchlistCompany {
  company_id: string;
  ticker: string;
  exchange: ExchangeCode;
  name: string;
  primary_commodity: string | null;
  market_cap_cad: number | null;
  added_at: string;
}

export async function getUserWatchlistIds(userId: string): Promise<Set<string>> {
  const client = createSupabaseServiceRoleClient();
  const { data, error } = await client
    .from("watchlists")
    .select("company_id")
    .eq("user_id", userId);
  if (error) {
    console.error("getUserWatchlistIds failed", error);
    return new Set();
  }
  return new Set((data ?? []).map((r) => String(r.company_id)));
}

export async function isCompanyWatched(
  userId: string,
  companyId: string,
): Promise<boolean> {
  const client = createSupabaseServiceRoleClient();
  const { data, error } = await client
    .from("watchlists")
    .select("id")
    .eq("user_id", userId)
    .eq("company_id", companyId)
    .maybeSingle();
  if (error) {
    console.error("isCompanyWatched failed", error);
    return false;
  }
  return data != null;
}

export async function getUserWatchlist(
  userId: string,
): Promise<WatchlistCompany[]> {
  const client = createSupabaseServiceRoleClient();
  const { data, error } = await client
    .from("watchlists")
    .select(
      `
        created_at,
        companies!inner (
          id,
          ticker,
          exchange,
          name,
          primary_commodity,
          market_cap_cad
        )
      `,
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("getUserWatchlist failed", error);
    return [];
  }

  type Row = {
    created_at: string;
    companies:
      | {
          id: string;
          ticker: string;
          exchange: ExchangeCode;
          name: string;
          primary_commodity: string | null;
          market_cap_cad: number | null;
        }
      | {
          id: string;
          ticker: string;
          exchange: ExchangeCode;
          name: string;
          primary_commodity: string | null;
          market_cap_cad: number | null;
        }[]
      | null;
  };

  const rows = (data ?? []) as unknown as Row[];
  return rows
    .map((r) => {
      const c = Array.isArray(r.companies) ? r.companies[0] : r.companies;
      if (!c) return null;
      return {
        company_id: c.id,
        ticker: c.ticker,
        exchange: c.exchange,
        name: c.name,
        primary_commodity: c.primary_commodity,
        market_cap_cad: c.market_cap_cad,
        added_at: r.created_at,
      } satisfies WatchlistCompany;
    })
    .filter((v): v is WatchlistCompany => v != null);
}

// ---------------------------------------------------------------------------
// Server Actions (form-invoked)
// ---------------------------------------------------------------------------

export async function addToWatchlistAction(companyId: string): Promise<void> {
  const userId = await requireUserId();
  const client = createSupabaseServiceRoleClient();
  const { error } = await client
    .from("watchlists")
    .insert({ user_id: userId, company_id: companyId });
  if (error && error.code !== "23505") {
    // 23505 = unique_violation (already watching). Silently succeed.
    throw error;
  }
  revalidatePath("/watchlist");
}

export async function removeFromWatchlistAction(
  companyId: string,
): Promise<void> {
  const userId = await requireUserId();
  const client = createSupabaseServiceRoleClient();
  const { error } = await client
    .from("watchlists")
    .delete()
    .eq("user_id", userId)
    .eq("company_id", companyId);
  if (error) throw error;
  revalidatePath("/watchlist");
}

/**
 * Used by the WatchlistToggle client component. Accepts one boolean so the
 * UI can flip state without calling two separate actions.
 */
export async function toggleWatchlistAction(
  companyId: string,
  watched: boolean,
): Promise<{ watched: boolean }> {
  if (watched) {
    await removeFromWatchlistAction(companyId);
    return { watched: false };
  }
  await addToWatchlistAction(companyId);
  return { watched: true };
}
