import {
  formatAuEq,
  formatInterceptSummary,
  formatTimeAgo,
} from "@/lib/format";
import { OreScoreBadge } from "@/components/OreScoreBadge";
import type { CompanyDrillRow } from "@/lib/companies";

export interface DrillResultsListProps {
  rows: CompanyDrillRow[];
}

export function DrillResultsList({ rows }: DrillResultsListProps) {
  if (rows.length === 0) {
    return (
      <div className="border border-dashed border-[--color-border] rounded-xl p-10 text-center text-neutral-500 text-sm">
        No parsed drill results for this company yet.
      </div>
    );
  }

  // Group by press release so a single release with many holes appears once
  // with a list of its intercepts underneath.
  const grouped = groupByRelease(rows);

  return (
    <div className="border border-[--color-border] rounded-xl overflow-hidden">
      {grouped.map((group, idx) => (
        <section
          key={group.press_release_id}
          className={
            "p-4 " +
            (idx === 0 ? "" : "border-t border-[--color-border]") +
            " hover:bg-[--color-muted]/30 transition-colors"
          }
        >
          <header className="flex items-start justify-between gap-3 mb-3">
            <div className="min-w-0">
              <a
                href={group.release_url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm font-medium text-neutral-100 hover:text-[--color-accent] transition-colors line-clamp-2"
              >
                {group.release_title}
                <span className="ml-1.5 text-xs text-neutral-600">↗</span>
              </a>
              <div className="mt-0.5 text-xs text-neutral-500">
                {formatTimeAgo(group.intercept_published_at)} ·{" "}
                {new Date(group.intercept_published_at).toLocaleDateString("en-CA")}
              </div>
            </div>
            <OreScoreBadge score={group.best_score} />
          </header>
          <ul className="space-y-1.5 font-mono text-[13px] text-neutral-300">
            {group.intercepts.map((i) => (
              <li
                key={i.intercept_id}
                className="flex items-start justify-between gap-3 py-1"
              >
                <span className="min-w-0">
                  <span className="text-neutral-500 mr-2">
                    {i.hole_id ?? "—"}
                  </span>
                  <span>
                    {formatInterceptSummary({
                      grade: i.grade,
                      gradeUnit: i.grade_unit,
                      commodity: i.commodity,
                      widthMeters: i.width_m,
                      fromMeters: i.from_m,
                      toMeters: i.to_m,
                    })}
                  </span>
                </span>
                <span className="whitespace-nowrap text-neutral-400 tabular-nums">
                  {formatAuEq(i.au_eq_g_t)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

interface ReleaseGroup {
  press_release_id: string;
  release_title: string;
  release_url: string;
  intercept_published_at: string;
  best_score: number | null;
  intercepts: CompanyDrillRow[];
}

function groupByRelease(rows: CompanyDrillRow[]): ReleaseGroup[] {
  const map = new Map<string, ReleaseGroup>();
  for (const row of rows) {
    const existing = map.get(row.press_release_id);
    if (existing) {
      existing.intercepts.push(row);
      if (
        row.ore_score != null &&
        (existing.best_score == null || row.ore_score > existing.best_score)
      ) {
        existing.best_score = row.ore_score;
      }
    } else {
      map.set(row.press_release_id, {
        press_release_id: row.press_release_id,
        release_title: row.release_title,
        release_url: row.release_url,
        intercept_published_at: row.intercept_published_at,
        best_score: row.ore_score,
        intercepts: [row],
      });
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    a.intercept_published_at < b.intercept_published_at ? 1 : -1,
  );
}
