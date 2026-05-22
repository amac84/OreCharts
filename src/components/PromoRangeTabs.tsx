import Link from "next/link";
import { PROMO_TIME_RANGES, type PromoTimeRangeDays } from "@/lib/promo";

const LABELS: Record<PromoTimeRangeDays, string> = {
  7: "7d",
  30: "30d",
  90: "90d",
  365: "1y",
};

export interface PromoRangeTabsProps {
  active: PromoTimeRangeDays;
  basePath: string;
}

export function PromoRangeTabs({ active, basePath }: PromoRangeTabsProps) {
  return (
    <div className="inline-flex items-center bg-[--color-muted] border border-[--color-border] rounded-md p-0.5">
      {PROMO_TIME_RANGES.map((days) => {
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
