import Link from "next/link";
import { commodityLabel } from "@/lib/format";
import { FEATURED_COMMODITIES } from "@/lib/leaderboard";

export interface CommodityTabsProps {
  /** Currently active commodity, or null for the overall (All) tab. */
  active: string | null;
  /** Days param to preserve in tab links. */
  days: number;
}

export function CommodityTabs({ active, days }: CommodityTabsProps) {
  const tabs: Array<{ key: string | null; href: string; label: string }> = [
    { key: null, href: queryUrl("/", { days }), label: "All" },
    ...FEATURED_COMMODITIES.map((c) => ({
      key: c,
      href: queryUrl(`/c/${c}`, { days }),
      label: commodityLabel(c),
    })),
  ];

  return (
    <div className="flex flex-wrap gap-1.5 -mx-1">
      {tabs.map((tab) => {
        const isActive = (tab.key ?? null) === (active ?? null);
        return (
          <Link
            key={tab.key ?? "all"}
            href={tab.href}
            className={
              "px-3 py-1.5 rounded-md text-sm font-medium transition-colors " +
              (isActive
                ? "bg-[--color-accent]/15 text-[--color-accent] border border-[--color-accent]/30"
                : "text-neutral-400 border border-transparent hover:bg-[--color-muted] hover:text-neutral-200")
            }
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );
}

function queryUrl(path: string, params: { days: number }): string {
  const search = new URLSearchParams();
  if (params.days) search.set("days", String(params.days));
  const qs = search.toString();
  return qs ? `${path}?${qs}` : path;
}
