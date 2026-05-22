-- Leaderboard projection.
--
-- Returns one row per press release: the strongest intercept (by ore_score,
-- breaking ties on AuEq grade) joined with company and release metadata. The
-- public leaderboards always read through this view so we never flood the
-- listing with 30 holes from a single release.

create view public.leaderboard_intercepts as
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
  'company + release metadata. Used by all public leaderboard pages.';
