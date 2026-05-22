import Link from "next/link";
import { requireUserId } from "@/lib/auth";
import { getUserPortfolios } from "@/lib/portfolios";
import { CreatePortfolioForm } from "@/components/CreatePortfolioForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Portfolios · OreCharts" };

export default async function PortfoliosPage() {
  const userId = await requireUserId();
  const portfolios = await getUserPortfolios(userId);

  return (
    <div className="space-y-8 max-w-3xl">
      <header>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
          Mock portfolios
        </h1>
        <p className="text-sm text-neutral-400 mt-1 max-w-xl">
          Paper-trade ideas from the leaderboard. Positions open at today&apos;s
          market price and track live P&L from there. Not investment advice.
        </p>
      </header>

      <section className="space-y-2">
        <h2 className="text-xs uppercase tracking-wider text-neutral-500">
          New portfolio
        </h2>
        <CreatePortfolioForm />
      </section>

      <section className="space-y-3">
        <h2 className="text-xs uppercase tracking-wider text-neutral-500">
          Your portfolios ({portfolios.length})
        </h2>
        {portfolios.length === 0 ? (
          <div className="border border-dashed border-[--color-border] rounded-xl p-10 text-center text-neutral-500 text-sm">
            No portfolios yet. Create one above to start tracking picks.
          </div>
        ) : (
          <ul className="border border-[--color-border] rounded-xl overflow-hidden">
            {portfolios.map((p, i) => (
              <li
                key={p.id}
                className={
                  "hover:bg-[--color-muted]/40 transition-colors " +
                  (i === 0 ? "" : "border-t border-[--color-border]")
                }
              >
                <Link
                  href={`/portfolios/${p.id}`}
                  className="flex items-center justify-between gap-3 p-4"
                >
                  <div>
                    <div className="font-medium text-neutral-100">{p.name}</div>
                    <div className="text-xs text-neutral-500 mt-0.5">
                      {p.position_count}{" "}
                      {p.position_count === 1 ? "position" : "positions"} ·
                      created{" "}
                      {new Date(p.created_at).toLocaleDateString("en-CA")}
                    </div>
                  </div>
                  <span className="text-neutral-600 text-sm">→</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
