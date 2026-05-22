import {
  getLeaderboard,
  parseTimeRange,
} from "@/lib/leaderboard";
import { LeaderboardTable } from "@/components/LeaderboardTable";
import { CommodityTabs } from "@/components/CommodityTabs";
import { LeaderboardHeader } from "@/components/LeaderboardHeader";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>;
}) {
  const { days: daysParam } = await searchParams;
  const days = parseTimeRange(daysParam);
  const rows = await getLeaderboard({ days });

  return (
    <div className="space-y-6">
      <LeaderboardHeader
        title="Drill Result Leaderboard"
        subtitle="The strongest drill intercepts from Canadian junior miners, ranked by AuEq-normalized OreScore. One row per press release."
        days={days}
        basePath="/"
        rows={rows}
      />
      <CommodityTabs active={null} days={days} />
      <LeaderboardTable rows={rows} />
    </div>
  );
}
