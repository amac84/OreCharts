import Link from "next/link";
import { requireUserId } from "@/lib/auth";
import { getUserWatchlist } from "@/lib/watchlist";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { LeaderboardRow } from "@/lib/leaderboard";
import { LeaderboardTable } from "@/components/LeaderboardTable";
import { formatExchange, formatMarketCap } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Watchlist · OreCharts" };

export default async function WatchlistPage() {
  const userId = await requireUserId();
  const watched = await getUserWatchlist(userId);

  const watchedIds = watched.map((w) => w.company_id);
  const drillRows = watchedIds.length > 0 ? await fetchDrillRows(watchedIds) : [];
  const companiesWithResults = new Set(drillRows.map((r) => r.company_id));
  const awaitingResults = watched.filter(
    (w) => !companiesWithResults.has(w.company_id),
  );

  return (
    <div className="space-y-8">
      <header className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            Your watchlist
          </h1>
          <p className="text-sm text-neutral-400 mt-1">
            Drill results from {watched.length}{" "}
            {watched.length === 1 ? "company" : "companies"} you&apos;re
            following.
          </p>
        </div>
      </header>

      {watched.length === 0 ? (
        <EmptyState />
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-xs uppercase tracking-wider text-neutral-500">
              Recent drill results
            </h2>
            <LeaderboardTable rows={drillRows} />
          </section>

          {awaitingResults.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-xs uppercase tracking-wider text-neutral-500">
                Awaiting drill results ({awaitingResults.length})
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {awaitingResults.map((c) => (
                  <Link
                    key={c.company_id}
                    href={`/company/${c.exchange.toLowerCase()}/${c.ticker}`}
                    className="border border-[--color-border] rounded-lg p-3 hover:bg-[--color-muted]/40 transition-colors group"
                  >
                    <div className="font-medium text-neutral-100 group-hover:text-[--color-accent] transition-colors truncate">
                      {c.name}
                    </div>
                    <div className="text-xs font-mono text-neutral-500 mt-0.5 flex items-center justify-between">
                      <span>
                        {formatExchange(c.exchange)}:{c.ticker}
                      </span>
                      <span>{formatMarketCap(c.market_cap_cad)}</span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function EmptyState() {
  return (
    <div className="border border-dashed border-[--color-border] rounded-xl p-12 text-center text-neutral-500">
      <div className="text-base text-neutral-300 font-medium">
        You aren&apos;t watching any companies yet.
      </div>
      <div className="mt-2 text-sm max-w-md mx-auto">
        Open a company from the{" "}
        <Link href="/" className="text-[--color-accent] hover:underline">
          leaderboard
        </Link>{" "}
        and tap{" "}
        <span className="inline-block px-1.5 py-0.5 rounded border border-[--color-border] text-xs font-mono">
          + Watchlist
        </span>{" "}
        to follow it.
      </div>
    </div>
  );
}

async function fetchDrillRows(companyIds: string[]): Promise<LeaderboardRow[]> {
  const client = await createSupabaseServerClient();
  const { data, error } = await client
    .from("leaderboard_intercepts")
    .select("*")
    .in("company_id", companyIds)
    .order("intercept_published_at", { ascending: false })
    .order("ore_score", { ascending: false })
    .limit(100);
  if (error) {
    console.error("watchlist drill rows failed", error);
    return [];
  }
  return (data ?? []) as unknown as LeaderboardRow[];
}
