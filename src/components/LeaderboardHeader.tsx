import { TimeRangeTabs } from "@/components/TimeRangeTabs";
import type { TimeRangeDays, LeaderboardRow } from "@/lib/leaderboard";

export interface LeaderboardHeaderProps {
  title: string;
  subtitle: string;
  days: TimeRangeDays;
  basePath: string;
  rows: LeaderboardRow[];
}

export function LeaderboardHeader(props: LeaderboardHeaderProps) {
  const top = props.rows[0];
  return (
    <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-4">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
          {props.title}
        </h1>
        <p className="text-sm text-neutral-400 max-w-xl">{props.subtitle}</p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Stat
          label="Releases"
          value={props.rows.length.toString()}
          hint={props.rows.length === 1 ? "in window" : "in window"}
        />
        <Stat
          label="Top score"
          value={top ? Math.round(top.ore_score).toString() : "—"}
          hint={top ? top.company_ticker : "no data"}
        />
        <TimeRangeTabs active={props.days} basePath={props.basePath} />
      </div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="hidden sm:flex flex-col items-end leading-tight px-3 border-r border-[--color-border] pr-4">
      <span className="text-[10px] uppercase tracking-wider text-neutral-500">
        {label}
      </span>
      <span className="font-mono font-semibold text-neutral-100 tabular-nums">
        {value}
      </span>
      <span className="text-[10px] text-neutral-600">{hint}</span>
    </div>
  );
}
