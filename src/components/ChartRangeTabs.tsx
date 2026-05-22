import Link from "next/link";
import { CHART_RANGES, type ChartRange } from "@/lib/stock-data";

const LABELS: Record<ChartRange, string> = {
  "1m": "1M",
  "3m": "3M",
  "6m": "6M",
  "1y": "1Y",
  "5y": "5Y",
};

export interface ChartRangeTabsProps {
  active: ChartRange;
  basePath: string;
}

export function ChartRangeTabs({ active, basePath }: ChartRangeTabsProps) {
  return (
    <div className="inline-flex items-center bg-[--color-muted] border border-[--color-border] rounded-md p-0.5">
      {CHART_RANGES.map((range) => {
        const isActive = range === active;
        return (
          <Link
            key={range}
            href={`${basePath}?range=${range}`}
            scroll={false}
            className={
              "px-2.5 py-1 text-xs font-medium rounded transition-colors " +
              (isActive
                ? "bg-[--color-background] text-white shadow-sm"
                : "text-neutral-400 hover:text-neutral-200")
            }
          >
            {LABELS[range]}
          </Link>
        );
      })}
    </div>
  );
}
