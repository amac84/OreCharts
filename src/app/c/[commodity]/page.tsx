import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  FEATURED_COMMODITIES,
  getLeaderboard,
  isFeaturedCommodity,
  parseTimeRange,
} from "@/lib/leaderboard";
import { commoditySymbol, commodityLabel } from "@/lib/format";
import { LeaderboardTable } from "@/components/LeaderboardTable";
import { CommodityTabs } from "@/components/CommodityTabs";
import { LeaderboardHeader } from "@/components/LeaderboardHeader";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ commodity: string }>;
  searchParams: Promise<{ days?: string }>;
}

export async function generateStaticParams() {
  return FEATURED_COMMODITIES.map((commodity) => ({ commodity }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { commodity } = await params;
  if (!isFeaturedCommodity(commodity)) return {};
  const label = commodityLabel(commodity);
  return {
    title: `${label} Drill Result Leaderboard — OreCharts`,
    description: `The strongest ${label} (${commoditySymbol(commodity)}) drill intercepts from Canadian junior miners, ranked by OreScore.`,
  };
}

export default async function CommodityLeaderboardPage({
  params,
  searchParams,
}: PageProps) {
  const { commodity } = await params;
  if (!isFeaturedCommodity(commodity)) {
    notFound();
  }

  const { days: daysParam } = await searchParams;
  const days = parseTimeRange(daysParam);
  const rows = await getLeaderboard({ days, commodity });
  const label = commodityLabel(commodity);
  const symbol = commoditySymbol(commodity);

  return (
    <div className="space-y-6">
      <LeaderboardHeader
        title={`${label} Leaderboard`}
        subtitle={`The strongest ${label.toLowerCase()} (${symbol}) drill intercepts from Canadian junior miners. Ranked by OreScore. One row per press release.`}
        days={days}
        basePath={`/c/${commodity}`}
        rows={rows}
      />
      <CommodityTabs active={commodity} days={days} />
      <LeaderboardTable rows={rows} />
    </div>
  );
}
