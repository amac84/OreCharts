import type { Metadata } from "next";
import {
  getPromoDisclosures,
  parsePromoTimeRange,
  formatPromoSpend,
} from "@/lib/promo";
import { PromoWatchTable } from "@/components/PromoWatchTable";
import { PromoRangeTabs } from "@/components/PromoRangeTabs";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "PromoScore Watch — OreCharts",
  description:
    "Hard-disclosure feed: every TSXV / CSE marketing + investor-relations engagement filed by Canadian junior miners. No hype scoring — facts only.",
};

export default async function PromoWatchPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>;
}) {
  const { days: daysParam } = await searchParams;
  const days = parsePromoTimeRange(daysParam);
  const rows = await getPromoDisclosures({ days });

  const disclosures = rows.length;
  const issuers = new Set(rows.map((r) => r.company_id)).size;
  const totalDisclosed = rows.reduce(
    (sum, r) => (r.total_value_cad != null ? sum + r.total_value_cad : sum),
    0,
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div className="space-y-1 max-w-3xl">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
            PromoScore Watch
          </h1>
          <p className="text-sm text-neutral-400">
            Hard disclosures only. Every row is a TSXV or CSE filing where an
            issuer formally engaged a third-party firm for investor relations,
            marketing, social-media, or newsletter work. OreScore is{" "}
            <span className="text-neutral-200">not affected</span> by these —
            this is a separate analytical surface so you can see promotional
            activity next to drill results, not baked into them.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Stat label="Disclosures" value={disclosures.toString()} />
          <Stat label="Issuers" value={issuers.toString()} />
          <Stat label="Disclosed $" value={formatPromoSpend(totalDisclosed || null)} />
          <PromoRangeTabs active={days} basePath="/promo" />
        </div>
      </header>

      <PromoWatchTable rows={rows} />

      <p className="text-xs text-neutral-600 max-w-3xl">
        Contract values may be understated: share- or option-only deals often
        omit a dollar figure, and term-only disclosures (e.g. &ldquo;12 months,
        compensation as previously disclosed&rdquo;) carry no value at all. We
        show exactly what the issuer filed — nothing inferred.
      </p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="hidden sm:flex flex-col items-end leading-tight px-3 border-r border-[--color-border] pr-4">
      <span className="text-[10px] uppercase tracking-wider text-neutral-500">
        {label}
      </span>
      <span className="font-mono font-semibold text-neutral-100 tabular-nums">
        {value}
      </span>
    </div>
  );
}
