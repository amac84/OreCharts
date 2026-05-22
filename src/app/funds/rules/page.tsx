import Link from "next/link";
import { getAllRulesHistory } from "@/lib/funds/queries";
import { formatCad } from "@/lib/format";
import type { ExitRule, FundRules } from "@/lib/funds/rules";

export const dynamic = "force-dynamic";

export default async function FundsRulesPage() {
  const history = await getAllRulesHistory();

  return (
    <div className="space-y-8">
      <nav className="text-xs text-neutral-500">
        <Link href="/funds" className="hover:text-[--color-accent]">
          Portfolio
        </Link>
        <span className="mx-2 text-neutral-700">/</span>
        <span className="text-neutral-300">Rulebook</span>
      </nav>

      <header className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
          Fund Rulebook
        </h1>
        <p className="text-sm text-neutral-400 max-w-2xl">
          Every trade OreCharts funds make is queued by the rules below. The
          rulebook is versioned — past trades reference the version that was
          active at the time, and historical versions never change.
        </p>
      </header>

      <section className="border border-[--color-border] rounded-xl p-4 space-y-3 text-sm">
        <div className="text-xs uppercase tracking-wider text-neutral-500 font-semibold">
          How the machinery runs
        </div>
        <ol className="list-decimal list-inside space-y-1.5 text-neutral-300 text-sm">
          <li>
            The digest cron ingests overnight drill releases and assigns an
            OreScore.
          </li>
          <li>
            The entry cron queues a <code className="font-mono text-xs">pending_open</code>{" "}
            trade for every drill intercept that clears its fund&apos;s gates.
          </li>
          <li>
            Next morning, 15 minutes after TSX open, the execution cron fills
            each queued trade at that day&apos;s opening price.
          </li>
          <li>
            After close, the EOD cron evaluates exit rules against every open
            position, writes any close rows, and snapshots NAV + benchmarks.
          </li>
        </ol>
      </section>

      <section className="border border-amber-500/30 bg-amber-500/5 rounded-xl p-4 text-xs text-amber-200/80 leading-relaxed">
        <strong className="text-amber-300">Backfilled trades.</strong> At
        launch, a one-time script replayed the rules over the previous 30 days
        of drill intercepts using historical Yahoo Finance opens and closes.
        Those trades are tagged <span className="font-mono">Backfilled</span>{" "}
        on their detail pages. Every trade opened after launch is live — the
        queue timestamp is immutable and the fill price is pulled
        mechanically.
      </section>

      {history.map((entry) => (
        <FundRulesBlock key={entry.fund.id} entry={entry} />
      ))}
    </div>
  );
}

function FundRulesBlock({
  entry,
}: {
  entry: Awaited<ReturnType<typeof getAllRulesHistory>>[number];
}) {
  const current = entry.versions[0];
  return (
    <section className="space-y-4">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">
            <Link
              href={`/funds/${entry.fund.slug}`}
              className="hover:text-[--color-accent]"
            >
              {entry.fund.name}
            </Link>
          </h2>
          {entry.fund.description && (
            <p className="text-xs text-neutral-500 mt-1 max-w-xl">
              {entry.fund.description}
            </p>
          )}
        </div>
        <span className="text-[10px] uppercase tracking-wider text-neutral-500 font-mono">
          v{current?.version ?? "—"} · starting NAV{" "}
          {formatCad(entry.fund.startingNavCad)}
        </span>
      </div>

      {entry.versions.length === 0 ? (
        <div className="text-sm text-neutral-500">No rules on file yet.</div>
      ) : (
        entry.versions.map((v, i) => (
          <div
            key={v.version}
            className={`border rounded-xl p-4 space-y-4 ${
              i === 0
                ? "border-[--color-accent]/30 bg-[--color-muted]/40"
                : "border-[--color-border] bg-[--color-muted]/20 opacity-80"
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="text-sm font-mono text-neutral-200">
                v{v.version} {i === 0 && <span className="text-[--color-accent] text-xs ml-2">current</span>}
              </div>
              <div className="text-xs text-neutral-500">
                Effective from {v.effectiveFrom.slice(0, 10)}
              </div>
            </div>
            {v.notes && (
              <div className="text-xs text-neutral-500 italic">{v.notes}</div>
            )}
            <EntryRules rules={v.rules} />
            <ExitRules rules={v.rules} />
          </div>
        ))
      )}
    </section>
  );
}

function EntryRules({ rules }: { rules: FundRules }) {
  const e = rules.entry;
  const lines: Array<[string, string]> = [
    ["OreScore ≥", String(e.ore_score_min)],
    ["LLM confidence ≥", e.confidence_min.toFixed(2)],
    ["Needs-review excluded", e.require_not_review ? "yes" : "no"],
    [
      "Commodity",
      e.commodity_whitelist == null
        ? "any"
        : e.commodity_whitelist.join(", "),
    ],
    ["Max market cap", formatCad(e.max_market_cap_cad)],
    ["Under active promotion", e.exclude_promoted ? "excluded" : "allowed"],
    ["Traded within", `${e.require_recent_trade_days} days`],
    ["Max open positions", String(e.max_open_positions)],
    ["Re-entry cooldown", `${e.reentry_cooldown_days} days`],
    ["Position size", formatCad(e.position_size_cad)],
  ];
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-neutral-500 font-semibold mb-2">
        Entry gates
      </div>
      <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2 text-xs">
        {lines.map(([label, value]) => (
          <div key={label}>
            <dt className="text-neutral-500">{label}</dt>
            <dd className="font-mono text-neutral-200">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function ExitRules({ rules }: { rules: FundRules }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-neutral-500 font-semibold mb-2">
        Exit rules (evaluated in priority order, highest to lowest)
      </div>
      <ol className="space-y-1.5 text-xs">
        {rules.exits.map((rule) => (
          <li
            key={rule.id}
            className="flex items-start gap-3 font-mono text-neutral-200"
          >
            <span className="inline-block text-neutral-500 shrink-0 w-36">
              {rule.id}
            </span>
            <span className="text-neutral-300">{describeRule(rule)}</span>
            <span className="ml-auto text-neutral-500 whitespace-nowrap shrink-0">
              {(rule.fraction * 100).toFixed(0)}% @{" "}
              {rule.execute_at === "close" ? "today close" : "next open"}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function describeRule(rule: ExitRule): string {
  switch (rule.type) {
    case "time":
      return `holding_days >= ${rule.days}`;
    case "loss":
      return `price <= entry * ${(1 - rule.drawdown).toFixed(2)}`;
    case "trailing":
      return `after ${rule.requires_tier}, price <= peak * ${(1 - rule.peak_drawdown).toFixed(2)}`;
    case "gain":
      return `price >= entry * ${rule.multiple.toFixed(2)}`;
    case "no_catalyst":
      return `held >= ${rule.min_hold_days}d, price <= peak * ${(1 - rule.peak_drawdown).toFixed(2)}, no OreScore >= ${rule.ore_score_threshold} in ${rule.lookback_days}d`;
  }
}
