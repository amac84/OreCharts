-- Promo Watch (Phase 7).
--
-- Captures hard marketing / IR engagement disclosures that TSXV + CSE issuers
-- are required to file as news releases. See docs/decisions.md rows 17-21.
--
-- Deliberately NOT captured: LLM-judged "hype score," social-media activity,
-- editorial promoter labels.

-- =============================================================================
-- Flag columns on existing tables
-- =============================================================================

alter table public.press_releases
  add column if not exists is_marketing_disclosure boolean not null default false;

alter table public.press_releases
  add column if not exists under_active_promotion boolean not null default false;

-- Denormalized onto intercepts so the leaderboard view can surface a "promoted"
-- badge without an extra join per row.
alter table public.drill_intercepts
  add column if not exists under_active_promotion boolean not null default false;

create index if not exists press_releases_marketing_disclosure_idx
  on public.press_releases (is_marketing_disclosure, published_at desc)
  where is_marketing_disclosure = true;

-- =============================================================================
-- Marketing engagements (one row per disclosed contract)
-- =============================================================================

create table if not exists public.marketing_engagements (
  id                uuid primary key default gen_random_uuid(),
  press_release_id  uuid not null references public.press_releases(id) on delete cascade,
  company_id        uuid not null references public.companies(id) on delete cascade,

  firm_name         text not null,
  -- Lowercased + stripped of corporate suffixes (Inc., Ltd., Corp., LLC, ...).
  -- Populated at insert time by pipeline code — kept editable so humans can
  -- merge near-duplicates once we see real data.
  firm_normalized   text not null,

  -- Contract economics. Any can be null if the release didn't disclose it.
  term_months       integer check (term_months is null or term_months > 0),
  total_value_cad   numeric(14, 2) check (total_value_cad is null or total_value_cad >= 0),
  payment_form      text check (payment_form in ('cash', 'shares', 'options', 'mixed', 'other')),
  scope             text check (scope in ('ir', 'marketing', 'social_media', 'newsletter', 'mixed', 'other')),

  -- Window of active promotion. Both nullable because releases often give
  -- only one or the other ("12-month term commencing [date]" or just "effective
  -- immediately"). Pipeline code computes ends_on from starts_on + term_months
  -- when possible so "currently under promotion" queries are cheap.
  starts_on         date,
  ends_on           date,

  -- Verbatim excerpt from the release — lets reviewers audit extraction quality
  -- without pulling the full raw_text.
  excerpt           text,

  created_at        timestamptz not null default now()
);

create index if not exists marketing_engagements_company_starts_idx
  on public.marketing_engagements (company_id, starts_on desc nulls last);

create index if not exists marketing_engagements_firm_starts_idx
  on public.marketing_engagements (firm_normalized, starts_on desc nulls last);

create index if not exists marketing_engagements_ends_idx
  on public.marketing_engagements (ends_on desc nulls last);

comment on table public.marketing_engagements is
  'Hard disclosures of marketing + IR contracts extracted from TSXV/CSE news releases. '
  'See docs/decisions.md rows 17-21.';

-- =============================================================================
-- Public-read RLS (per-issuer disclosures are public; firm-level aggregates
-- below are admin-only)
-- =============================================================================

alter table public.marketing_engagements enable row level security;

create policy "public read marketing_engagements"
  on public.marketing_engagements for select to anon, authenticated using (true);

-- =============================================================================
-- Public view: per-company exposure metrics
-- =============================================================================
--
-- Four raw metrics displayed side-by-side with OreScore. No synthesized score.
-- See docs/decisions.md row 20.

create or replace view public.company_promo_exposure
with (security_invoker = true) as
with active as (
  select
    me.company_id,
    count(*) filter (
      where coalesce(me.ends_on, (current_date + 365)) >= current_date
        and coalesce(me.starts_on, me.created_at::date) <= current_date
    )                                                         as active_engagements,
    sum(me.total_value_cad) filter (
      where coalesce(me.starts_on, me.created_at::date) >= (current_date - interval '90 days')
    )                                                         as promo_spend_cad_trailing_90d,
    max(coalesce(me.starts_on, me.created_at::date))          as last_engagement_announced_on,
    count(*)                                                  as engagement_history_count
  from public.marketing_engagements me
  group by me.company_id
)
select
  c.id                                                        as company_id,
  c.ticker                                                    as company_ticker,
  c.exchange                                                  as company_exchange,
  c.name                                                      as company_name,
  coalesce(active.active_engagements, 0)                      as active_engagements,
  active.promo_spend_cad_trailing_90d,
  active.last_engagement_announced_on,
  coalesce(active.engagement_history_count, 0)                as engagement_history_count,
  case
    when active.last_engagement_announced_on is null then null
    else (current_date - active.last_engagement_announced_on)
  end                                                         as days_since_last_engagement
from public.companies c
left join active on active.company_id = c.id;

comment on view public.company_promo_exposure is
  'Per-company promotional exposure metrics — active engagements, trailing-90d '
  'spend, and history count. Shown side-by-side with OreScore on the public '
  'company profile page. No synthesized score (decisions.md row 20).';

-- =============================================================================
-- Admin-only view: firm-level aggregates
-- =============================================================================
--
-- Kept in the public schema for query-path simplicity, but access is revoked
-- from anon + authenticated so only the service role (used by admin API
-- routes that first check `isCurrentUserAdmin()`) can read it.
-- See docs/decisions.md rows 19 + 21.

create or replace view public.firm_promo_aggregates
with (security_invoker = true) as
select
  me.firm_normalized,
  min(me.firm_name)                                                 as firm_name_sample,
  count(*)                                                          as engagement_count,
  count(distinct me.company_id)                                     as issuer_count,
  sum(me.total_value_cad)                                           as total_spend_cad,
  count(*) filter (
    where coalesce(me.ends_on, (current_date + 365)) >= current_date
      and coalesce(me.starts_on, me.created_at::date) <= current_date
  )                                                                 as active_engagement_count,
  min(coalesce(me.starts_on, me.created_at::date))                  as first_engagement_on,
  max(coalesce(me.starts_on, me.created_at::date))                  as last_engagement_on
from public.marketing_engagements me
group by me.firm_normalized;

comment on view public.firm_promo_aggregates is
  'ADMIN-ONLY. Rolled-up view of how many issuers each IR / marketing firm '
  'has contracted with. Access revoked from anon + authenticated; only the '
  'service role reads this (via /admin routes that check ADMIN_EMAILS).';

revoke all on public.firm_promo_aggregates from anon, authenticated;

-- =============================================================================
-- Leaderboard view: re-create with the promo flag appended
-- =============================================================================

drop view if exists public.leaderboard_intercepts;

create view public.leaderboard_intercepts
with (security_invoker = true) as
select
  di.id                       as intercept_id,
  di.press_release_id,
  di.company_id,
  di.hole_id,
  di.project_name,
  di.from_m,
  di.to_m,
  di.width_m,
  di.true_width_m,
  di.commodity,
  di.grade,
  di.grade_unit,
  di.au_eq_g_t,
  di.grade_x_width,
  di.confidence,
  di.needs_review,
  di.intercept_published_at,
  di.ore_score,
  di.under_active_promotion,
  c.ticker                    as company_ticker,
  c.exchange                  as company_exchange,
  c.name                      as company_name,
  c.primary_commodity         as company_primary_commodity,
  c.market_cap_cad            as company_market_cap_cad,
  pr.title                    as release_title,
  pr.sedar_url                as release_url
from (
  select
    di.*,
    row_number() over (
      partition by di.press_release_id
      order by di.ore_score desc nulls last,
               di.au_eq_g_t desc nulls last,
               di.grade_x_width desc nulls last
    ) as rn
  from public.drill_intercepts di
  where di.ore_score is not null
    and di.needs_review = false
) di
join public.companies c on c.id = di.company_id
join public.press_releases pr on pr.id = di.press_release_id
where di.rn = 1;

comment on view public.leaderboard_intercepts is
  'One row per press release: the highest-scoring drill intercept joined with '
  'company + release metadata. Used by all public leaderboard pages. Includes '
  'the under_active_promotion flag so the UI can render a "promoted" badge.';
