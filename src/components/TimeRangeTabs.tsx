import Link from "next/link";
import { TIME_RANGES, type TimeRangeDays } from "@/lib/leaderboard";

const LABELS: Record<TimeRangeDays, string> = {
  1: "24h",
  7: "7d",
  30: "30d",
  90: "90d",
};

export interface TimeRangeTabsProps {
  active: TimeRangeDays;
  /** Path for the current page; days param is appended. */
  basePath: string;
}

export function TimeRangeTabs({ active, basePath }: TimeRangeTabsProps) {
  return (
    <div className="inline-flex items-center bg-[--color-muted] border border-[--color-border] rounded-md p-0.5">
      {TIME_RANGES.map((days) => {
        const isActive = days === active;
        return (
          <Link
            key={days}
            href={`${basePath}?days=${days}`}
            className={
              "px-2.5 py-1 text-xs font-medium rounded transition-colors " +
              (isActive
                ? "bg-[--color-background] text-white shadow-sm"
                : "text-neutral-400 hover:text-neutral-200")
            }
          >
            {LABELS[days]}
          </Link>
        );
      })}
    </div>
  );
}
