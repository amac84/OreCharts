import {
  formatEngagementScope,
  formatPaymentForm,
  formatPromoSpend,
  type CompanyEngagement,
  type CompanyPromoExposure,
} from "@/lib/promo";
import { formatTimeAgo } from "@/lib/format";

export interface CompanyPromoPanelProps {
  exposure: CompanyPromoExposure | null;
  engagements: CompanyEngagement[];
}

export function CompanyPromoPanel({
  exposure,
  engagements,
}: CompanyPromoPanelProps) {
  // Don't render the section at all when there's nothing to say. The promo
  // surface is deliberately discrete — absent unless the company has at least
  // one filed disclosure.
  if (!exposure || exposure.engagement_history_count === 0) {
    return null;
  }

  const activeCount = exposure.active_engagements;
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-neutral-300 uppercase tracking-wider">
            Promotional activity
          </h2>
          <p className="text-xs text-neutral-500 mt-0.5 max-w-xl">
            Disclosed IR / marketing engagements. Shown separately from
            OreScore — factual context, not a ranking input.
          </p>
        </div>
        {activeCount > 0 && (
          <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300 text-xs font-medium whitespace-nowrap">
            <span className="size-1.5 rounded-full bg-amber-300" />
            {activeCount} active
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Stat
          label="Active engagements"
          value={activeCount.toString()}
          tone={activeCount > 0 ? "amber" : "neutral"}
        />
        <Stat
          label="90d disclosed $"
          value={formatPromoSpend(exposure.promo_spend_cad_trailing_90d)}
        />
        <Stat
          label="Lifetime"
          value={exposure.engagement_history_count.toString()}
          suffix={
            exposure.engagement_history_count === 1
              ? "engagement"
              : "engagements"
          }
        />
        <Stat
          label="Most recent"
          value={
            exposure.days_since_last_engagement != null
              ? `${exposure.days_since_last_engagement}d`
              : "—"
          }
          suffix={exposure.days_since_last_engagement != null ? "ago" : ""}
        />
      </div>

      {engagements.length > 0 && (
        <div className="border border-[--color-border] rounded-xl overflow-hidden">
          {engagements.map((e, idx) => (
            <EngagementRow key={e.id} engagement={e} first={idx === 0} />
          ))}
        </div>
      )}
    </section>
  );
}

function EngagementRow({
  engagement,
  first,
}: {
  engagement: CompanyEngagement;
  first: boolean;
}) {
  return (
    <div
      className={
        "p-4 " +
        (first ? "" : "border-t border-[--color-border]") +
        " hover:bg-[--color-muted]/30 transition-colors"
      }
    >
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-neutral-100">
              {engagement.firm_name}
            </span>
            <span className="text-[11px] font-mono px-1.5 py-0.5 rounded border border-[--color-border] bg-[--color-muted] text-neutral-300">
              {formatEngagementScope(engagement.scope)}
            </span>
            {engagement.is_active_now && (
              <span className="text-[11px] px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-300">
                Active
              </span>
            )}
          </div>
          <a
            href={engagement.release_url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-block text-xs text-neutral-500 hover:text-[--color-accent] transition-colors"
          >
            {engagement.release_title}
            <span className="ml-1 text-neutral-600">↗</span>
          </a>
        </div>
        <div className="text-right whitespace-nowrap">
          <div className="font-mono tabular-nums text-sm text-neutral-200">
            {formatPromoSpend(engagement.total_value_cad)}
          </div>
          <div className="text-[11px] text-neutral-500">
            {formatTimeAgo(engagement.release_published_at)}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-400 font-mono">
        {engagement.term_months != null && (
          <span>{engagement.term_months}-month term</span>
        )}
        <span>Paid in {formatPaymentForm(engagement.payment_form).toLowerCase()}</span>
        {engagement.starts_on && (
          <span>
            {engagement.starts_on}
            {engagement.ends_on ? ` → ${engagement.ends_on}` : ""}
          </span>
        )}
      </div>

      {engagement.excerpt && (
        <p className="mt-2 text-xs text-neutral-500 italic leading-relaxed line-clamp-3">
          &ldquo;{engagement.excerpt}&rdquo;
        </p>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  suffix,
  tone = "neutral",
}: {
  label: string;
  value: string;
  suffix?: string;
  tone?: "neutral" | "amber";
}) {
  const valueClass =
    tone === "amber" && value !== "0"
      ? "text-amber-300"
      : "text-neutral-100";
  return (
    <div className="rounded-lg border border-[--color-border] bg-[--color-muted]/40 px-3 py-2">
      <div className="text-[10px] uppercase tracking-wider text-neutral-500">
        {label}
      </div>
      <div className="mt-0.5 flex items-baseline gap-1.5">
        <span className={`font-mono font-semibold tabular-nums text-sm ${valueClass}`}>
          {value}
        </span>
        {suffix && (
          <span className="text-[10px] text-neutral-500">{suffix}</span>
        )}
      </div>
    </div>
  );
}
