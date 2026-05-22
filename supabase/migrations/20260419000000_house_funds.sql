-- House Funds.
--
-- Three publicly-visible OreCharts-managed mock portfolios (Discovery,
-- High-Grade Gold, Small-Cap Catalyst) driven mechanically by OreScore.
-- Every buy links to the drill intercept that justified it, every sell
-- links to the exit rule that fired, and a daily NAV snapshot powers the
-- public performance charts and benchmark comparison.
--
-- Credibility is enforced at the DB layer:
--   * fund_trades and fund_nav_history are append-only (UPDATE/DELETE
--     blocked by trigger; service role included).
--   * fund_rules is versioned — past trades reference the rule version
--     that was live when they executed; rule rows are themselves
--     append-only.

set check_function_bodies = off;

-- =============================================================================
-- ENUMS
-- =============================================================================

create type fund_trade_action as enum ('open', 'close');

create type fund_trade_status as enum (
  'pending_open',   -- queued buy; waiting for next-day open price
  'pending_close',  -- queued sell; waiting for next-day open price
  'executed',       -- trade filled at a known price
  'cancelled'       -- never filled (e.g. delisted between queue and execution)
);

-- Mirrors the seven rule identifiers in the exit engine. Kept as a plain
-- text column (not an enum) so adding a v2 rule id doesn't require a
-- migration — but documented here for reference:
--
--   open rule:
--     entry_v1
--
--   exit rules (priority order, high -> low):
--     time_stop_90
--     loss_stop_40
--     trailing_stop_30
--     tier_3
--     tier_2
--     tier_1
--     no_catalyst

-- =============================================================================
-- FUNDS
-- =============================================================================

create table public.funds (
  id                     uuid primary key default gen_random_uuid(),
  slug                   text not null unique,
  name                   text not null,
  tagline                text,
  description            text,
  starting_nav_cad       numeric(14, 2) not null default 100000,
  inception_date         date not null default current_date,
  is_active              boolean not null default true,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

create index funds_active_idx on public.funds (is_active, slug);

-- =============================================================================
-- FUND RULES (versioned, append-only)
-- =============================================================================

create table public.fund_rules (
  id                uuid primary key default gen_random_uuid(),
  fund_id           uuid not null references public.funds(id) on delete cascade,
  version           integer not null,
  effective_from    timestamptz not null default now(),
  rules_json        jsonb not null,
  notes             text,
  created_at        timestamptz not null default now(),
  unique (fund_id, version)
);

create index fund_rules_fund_version_idx
  on public.fund_rules (fund_id, version desc);

comment on table public.fund_rules is
  'Versioned ruleset per fund. Append-only: new ruleset => new version row. '
  'Never update or delete existing rows — past trades reference their rule '
  'version and the historical rules must remain visible in the UI.';

-- =============================================================================
-- FUND TRADES (append-only log)
-- =============================================================================

create table public.fund_trades (
  id                   uuid primary key default gen_random_uuid(),
  fund_id              uuid not null references public.funds(id) on delete restrict,
  company_id           uuid not null references public.companies(id) on delete restrict,
  action               fund_trade_action not null,
  status               fund_trade_status not null,

  -- Opens and closes for the same position share a trade_group_id so the
  -- UI can render "trade #42" with its open + every crystallization + the
  -- final exit together. The open row's id equals its own trade_group_id
  -- (enforced at insert time by entry-engine.ts).
  trade_group_id       uuid not null,

  -- Populated only on opens.
  drill_intercept_id   uuid references public.drill_intercepts(id) on delete set null,

  -- Rule metadata.
  rule_version         integer not null,
  entry_rule_id        text,                 -- populated on opens, e.g. 'entry_v1'
  exit_rule_id         text,                 -- populated on closes, e.g. 'tier_1'

  -- Trade economics. Price is null while status = pending_open / pending_close.
  shares               numeric(18, 4) not null check (shares > 0),
  price                numeric(14, 4) check (price is null or price > 0),
  notional_cad         numeric(14, 2),       -- shares * price, filled on execution

  -- Time fields.
  queued_at            timestamptz not null default now(),
  executed_on          date,                 -- filled when status flips to 'executed'
  created_at           timestamptz not null default now(),

  -- Freeform annotation for the trade detail page (e.g. a quote from the
  -- drill release or a short thesis line). Never rewritten after insert.
  note                 text
);

create index fund_trades_fund_executed_idx
  on public.fund_trades (fund_id, executed_on desc nulls last);
create index fund_trades_group_idx
  on public.fund_trades (trade_group_id);
create index fund_trades_status_idx
  on public.fund_trades (status, queued_at);
create index fund_trades_company_idx
  on public.fund_trades (company_id, executed_on desc);
create index fund_trades_intercept_idx
  on public.fund_trades (drill_intercept_id)
  where drill_intercept_id is not null;

comment on table public.fund_trades is
  'Append-only log of every fund trade. Current positions are derived from '
  'this log (see src/lib/funds/positions.ts). Rows are NEVER updated or '
  'deleted after insert — the UPDATE/DELETE triggers below block it even '
  'for the service role. Status transitions (pending_* -> executed) happen '
  'by inserting a new row that supersedes, not by mutating the old one... '
  'except the single controlled case where queued opens/closes have their '
  'price/status filled in (see allow_trade_fill() below).';

-- =============================================================================
-- FUND NAV HISTORY (append-only daily snapshots)
-- =============================================================================

create table public.fund_nav_history (
  fund_id              uuid not null references public.funds(id) on delete restrict,
  date                 date not null,
  cash_cad             numeric(14, 2) not null,
  holdings_value_cad   numeric(14, 2) not null,
  total_nav_cad        numeric(14, 2) not null,
  -- Benchmark index closing levels for the same date. Nullable because the
  -- NAV job shouldn't fail if Yahoo returns no quote for GDXJ/XAU on a
  -- given day.
  benchmark_gdxj       numeric(14, 4),
  benchmark_xau        numeric(14, 4),
  created_at           timestamptz not null default now(),
  primary key (fund_id, date)
);

create index fund_nav_history_date_idx
  on public.fund_nav_history (date desc);

comment on table public.fund_nav_history is
  'Daily NAV + benchmark snapshots per fund. Append-only — once a day is '
  'written it is never rewritten (see block_update_delete trigger).';

-- =============================================================================
-- FUND BENCHMARKS (reference data for the NAV job)
-- =============================================================================

create table public.fund_benchmarks (
  id            text primary key,         -- 'gdxj', 'xau'
  symbol        text not null,            -- yahoo symbol, e.g. 'GDXJ', '^XAU'
  display_name  text not null,
  description   text
);

insert into public.fund_benchmarks (id, symbol, display_name, description) values
  ('gdxj', 'GDXJ', 'VanEck Junior Gold Miners ETF',
   'Tracks junior gold mining companies globally. Primary benchmark for OreCharts funds.'),
  ('xau',  '^XAU', 'PHLX Gold/Silver Sector Index',
   'Broad precious metals miners index. Secondary benchmark.');

-- =============================================================================
-- APPEND-ONLY ENFORCEMENT
-- =============================================================================
--
-- Block UPDATE and DELETE on the public track-record tables. The single
-- exception is the controlled fill of pending fund_trades rows (price +
-- status + executed_on only). Everything else is immutable.

create or replace function public.block_update_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception
    'Table %.% is append-only; UPDATE and DELETE are not permitted.',
    tg_table_schema, tg_table_name
    using errcode = '42501';
end;
$$;

create or replace function public.allow_trade_fill()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  immutable_changed boolean;
begin
  -- Only the narrow fill transition is allowed:
  --   pending_open  -> executed (or cancelled)
  --   pending_close -> executed (or cancelled)
  if old.status not in ('pending_open', 'pending_close') then
    raise exception
      'fund_trades row % is already %, cannot be modified.',
      old.id, old.status
      using errcode = '42501';
  end if;

  if new.status not in ('executed', 'cancelled') then
    raise exception
      'fund_trades row % can only transition to executed or cancelled.',
      old.id
      using errcode = '42501';
  end if;

  -- These fields are immutable even during the fill.
  immutable_changed :=
        new.id                is distinct from old.id
     or new.fund_id            is distinct from old.fund_id
     or new.company_id         is distinct from old.company_id
     or new.action             is distinct from old.action
     or new.trade_group_id     is distinct from old.trade_group_id
     or new.drill_intercept_id is distinct from old.drill_intercept_id
     or new.rule_version       is distinct from old.rule_version
     or new.entry_rule_id      is distinct from old.entry_rule_id
     or new.exit_rule_id       is distinct from old.exit_rule_id
     or new.shares             is distinct from old.shares
     or new.queued_at          is distinct from old.queued_at
     or new.created_at         is distinct from old.created_at
     or new.note               is distinct from old.note;

  if immutable_changed then
    raise exception
      'fund_trades row %: only price, notional_cad, status, executed_on may '
      'change during a fill.',
      old.id
      using errcode = '42501';
  end if;

  return new;
end;
$$;

-- fund_trades: allow controlled fills (UPDATE via trigger); block DELETE.
create trigger fund_trades_allow_fill
  before update on public.fund_trades
  for each row execute function public.allow_trade_fill();

create trigger fund_trades_block_delete
  before delete on public.fund_trades
  for each row execute function public.block_update_delete();

-- fund_nav_history: block both UPDATE and DELETE.
create trigger fund_nav_history_block_update
  before update on public.fund_nav_history
  for each row execute function public.block_update_delete();

create trigger fund_nav_history_block_delete
  before delete on public.fund_nav_history
  for each row execute function public.block_update_delete();

-- fund_rules: block UPDATE and DELETE. Rule changes = new version row.
create trigger fund_rules_block_update
  before update on public.fund_rules
  for each row execute function public.block_update_delete();

create trigger fund_rules_block_delete
  before delete on public.fund_rules
  for each row execute function public.block_update_delete();

-- =============================================================================
-- updated_at for funds
-- =============================================================================

create trigger funds_set_updated_at
  before update on public.funds
  for each row execute function public.set_updated_at();

-- =============================================================================
-- ROW LEVEL SECURITY — public read, service-role write
-- =============================================================================

alter table public.funds             enable row level security;
alter table public.fund_rules        enable row level security;
alter table public.fund_trades       enable row level security;
alter table public.fund_nav_history  enable row level security;
alter table public.fund_benchmarks   enable row level security;

create policy "public read funds"
  on public.funds for select to anon, authenticated using (true);

create policy "public read fund_rules"
  on public.fund_rules for select to anon, authenticated using (true);

create policy "public read fund_trades"
  on public.fund_trades for select to anon, authenticated
  using (status = 'executed');

create policy "public read fund_nav_history"
  on public.fund_nav_history for select to anon, authenticated using (true);

create policy "public read fund_benchmarks"
  on public.fund_benchmarks for select to anon, authenticated using (true);

-- =============================================================================
-- HELPER VIEW — fund position reducer
-- =============================================================================
--
-- Materializes current position state from the append-only fund_trades log.
-- Not a materialized view (we want it always-fresh); query volume is low
-- because each fund holds at most ~20 positions.

create or replace view public.fund_open_positions as
with trades as (
  select
    t.*,
    case when t.action = 'open'  then  t.shares else 0 end as shares_opened,
    case when t.action = 'close' then  t.shares else 0 end as shares_closed,
    case when t.action = 'open'  then  t.shares * t.price else 0 end as cost_basis,
    case when t.action = 'close' then  t.shares * t.price else 0 end as realized_proceeds
  from public.fund_trades t
  where t.status = 'executed'
),
groups as (
  select
    t.fund_id,
    t.company_id,
    t.trade_group_id,
    sum(t.shares_opened)                                                   as shares_opened_total,
    sum(t.shares_closed)                                                   as shares_closed_total,
    sum(t.cost_basis)                                                      as total_cost_basis,
    sum(t.realized_proceeds)                                               as total_realized,
    min(case when t.action = 'open'  then t.executed_on end)               as opened_on,
    max(case when t.action = 'close' then t.executed_on end)               as last_close_on,
    min(case when t.action = 'open'  then t.price end)                     as entry_price,
    -- Exit rule ids that have already fired on this group.
    array_remove(array_agg(distinct t.exit_rule_id), null)                 as exit_rules_taken
  from trades t
  group by t.fund_id, t.company_id, t.trade_group_id
)
select
  g.fund_id,
  g.company_id,
  g.trade_group_id,
  g.opened_on,
  g.entry_price,
  g.shares_opened_total,
  g.shares_closed_total,
  (g.shares_opened_total - g.shares_closed_total) as shares_remaining,
  g.total_cost_basis,
  g.total_realized,
  g.exit_rules_taken
from groups g
where (g.shares_opened_total - g.shares_closed_total) > 0.0001;

comment on view public.fund_open_positions is
  'Current open positions derived from the append-only fund_trades log. '
  'shares_remaining = opened - closed. Consumed by the exit engine and '
  'the fund detail page.';

-- =============================================================================
-- SEED: three house funds + v1 rules
-- =============================================================================

insert into public.funds (slug, name, tagline, description, starting_nav_cad) values
  ('discovery',
   'OreCharts Discovery Fund',
   'Cross-commodity drill signal, $100K notional.',
   'Buys any junior with an OreScore of 70 or higher and a market cap under $500M CAD. The widest OreScore thesis — proves the core signal works across commodities.',
   100000),
  ('high-grade-gold',
   'OreCharts High-Grade Gold Fund',
   'Gold only, OreScore 85+, $100K notional.',
   'Gold intercepts only, with a stricter OreScore floor of 85. The "blue chip" concentrate of the drill-result universe.',
   100000),
  ('small-cap-catalyst',
   'OreCharts Small-Cap Catalyst Fund',
   'Market cap under $50M, $100K notional.',
   'Any commodity but only issuers with a market cap below $50M CAD. Maximum torque — proves the small-cap amplification baked into OreScore.',
   100000);

-- v1 rule payloads. The rules_json schema is interpreted by src/lib/funds/rules.ts.
insert into public.fund_rules (fund_id, version, rules_json, notes)
select
  f.id,
  1,
  jsonb_build_object(
    'entry', jsonb_build_object(
      'ore_score_min',        70,
      'confidence_min',       0.80,
      'require_not_review',   true,
      'commodity_whitelist',  null::text[],
      'max_market_cap_cad',   500000000,
      'exclude_promoted',     true,
      'require_recent_trade_days', 5,
      'max_open_positions',   20,
      'reentry_cooldown_days', 60,
      'position_size_cad',    5000
    ),
    'exits', jsonb_build_array(
      jsonb_build_object('id', 'time_stop_90',     'type', 'time',     'days', 90,   'fraction', 1.0, 'execute_at', 'close'),
      jsonb_build_object('id', 'loss_stop_40',     'type', 'loss',     'drawdown', 0.40, 'fraction', 1.0, 'execute_at', 'next_open'),
      jsonb_build_object('id', 'trailing_stop_30', 'type', 'trailing', 'peak_drawdown', 0.30, 'requires_tier', 'tier_1', 'fraction', 1.0, 'execute_at', 'next_open'),
      jsonb_build_object('id', 'tier_3',           'type', 'gain',     'multiple', 3.0,  'fraction', 0.25, 'execute_at', 'close'),
      jsonb_build_object('id', 'tier_2',           'type', 'gain',     'multiple', 2.0,  'fraction', 0.25, 'execute_at', 'close'),
      jsonb_build_object('id', 'tier_1',           'type', 'gain',     'multiple', 1.4,  'fraction', 0.25, 'execute_at', 'close'),
      jsonb_build_object('id', 'no_catalyst',      'type', 'no_catalyst', 'min_hold_days', 60, 'peak_drawdown', 0.20, 'ore_score_threshold', 50, 'lookback_days', 60, 'fraction', 1.0, 'execute_at', 'next_open')
    )
  ),
  'Initial ruleset at fund launch.'
from public.funds f
where f.slug = 'discovery';

insert into public.fund_rules (fund_id, version, rules_json, notes)
select
  f.id,
  1,
  jsonb_build_object(
    'entry', jsonb_build_object(
      'ore_score_min',        85,
      'confidence_min',       0.80,
      'require_not_review',   true,
      'commodity_whitelist',  jsonb_build_array('gold'),
      'max_market_cap_cad',   500000000,
      'exclude_promoted',     true,
      'require_recent_trade_days', 5,
      'max_open_positions',   20,
      'reentry_cooldown_days', 60,
      'position_size_cad',    5000
    ),
    'exits', jsonb_build_array(
      jsonb_build_object('id', 'time_stop_90',     'type', 'time',     'days', 90,   'fraction', 1.0, 'execute_at', 'close'),
      jsonb_build_object('id', 'loss_stop_40',     'type', 'loss',     'drawdown', 0.40, 'fraction', 1.0, 'execute_at', 'next_open'),
      jsonb_build_object('id', 'trailing_stop_30', 'type', 'trailing', 'peak_drawdown', 0.30, 'requires_tier', 'tier_1', 'fraction', 1.0, 'execute_at', 'next_open'),
      jsonb_build_object('id', 'tier_3',           'type', 'gain',     'multiple', 3.0,  'fraction', 0.25, 'execute_at', 'close'),
      jsonb_build_object('id', 'tier_2',           'type', 'gain',     'multiple', 2.0,  'fraction', 0.25, 'execute_at', 'close'),
      jsonb_build_object('id', 'tier_1',           'type', 'gain',     'multiple', 1.4,  'fraction', 0.25, 'execute_at', 'close'),
      jsonb_build_object('id', 'no_catalyst',      'type', 'no_catalyst', 'min_hold_days', 60, 'peak_drawdown', 0.20, 'ore_score_threshold', 50, 'lookback_days', 60, 'fraction', 1.0, 'execute_at', 'next_open')
    )
  ),
  'Initial ruleset at fund launch.'
from public.funds f
where f.slug = 'high-grade-gold';

insert into public.fund_rules (fund_id, version, rules_json, notes)
select
  f.id,
  1,
  jsonb_build_object(
    'entry', jsonb_build_object(
      'ore_score_min',        70,
      'confidence_min',       0.80,
      'require_not_review',   true,
      'commodity_whitelist',  null::text[],
      'max_market_cap_cad',   50000000,
      'exclude_promoted',     true,
      'require_recent_trade_days', 5,
      'max_open_positions',   20,
      'reentry_cooldown_days', 60,
      'position_size_cad',    5000
    ),
    'exits', jsonb_build_array(
      jsonb_build_object('id', 'time_stop_90',     'type', 'time',     'days', 90,   'fraction', 1.0, 'execute_at', 'close'),
      jsonb_build_object('id', 'loss_stop_40',     'type', 'loss',     'drawdown', 0.40, 'fraction', 1.0, 'execute_at', 'next_open'),
      jsonb_build_object('id', 'trailing_stop_30', 'type', 'trailing', 'peak_drawdown', 0.30, 'requires_tier', 'tier_1', 'fraction', 1.0, 'execute_at', 'next_open'),
      jsonb_build_object('id', 'tier_3',           'type', 'gain',     'multiple', 3.0,  'fraction', 0.25, 'execute_at', 'close'),
      jsonb_build_object('id', 'tier_2',           'type', 'gain',     'multiple', 2.0,  'fraction', 0.25, 'execute_at', 'close'),
      jsonb_build_object('id', 'tier_1',           'type', 'gain',     'multiple', 1.4,  'fraction', 0.25, 'execute_at', 'close'),
      jsonb_build_object('id', 'no_catalyst',      'type', 'no_catalyst', 'min_hold_days', 60, 'peak_drawdown', 0.20, 'ore_score_threshold', 50, 'lookback_days', 60, 'fraction', 1.0, 'execute_at', 'next_open')
    )
  ),
  'Initial ruleset at fund launch.'
from public.funds f
where f.slug = 'small-cap-catalyst';
