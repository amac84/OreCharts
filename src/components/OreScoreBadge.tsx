import { scoreTier } from "@/lib/format";

const TIER_STYLES: Record<ReturnType<typeof scoreTier>, string> = {
  high: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  mid: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  low: "bg-neutral-500/10 text-neutral-400 border-neutral-700",
};

export function OreScoreBadge({ score }: { score: number | null }) {
  if (score == null) {
    return (
      <span className="inline-flex items-center justify-center min-w-[2.75rem] h-7 px-2 rounded-md border border-neutral-800 text-neutral-600 text-sm font-mono">
        —
      </span>
    );
  }
  const tier = scoreTier(score);
  return (
    <span
      className={`inline-flex items-center justify-center min-w-[2.75rem] h-7 px-2 rounded-md border text-sm font-mono font-semibold tabular-nums ${TIER_STYLES[tier]}`}
      title="OreScore — composite signal combining intercept quality with company context"
    >
      {Math.round(score)}
    </span>
  );
}
