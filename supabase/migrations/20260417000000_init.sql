-- OreCharts initial schema
-- Phase 1: foundational tables for companies, press releases, drill intercepts,
-- stock prices, user watchlists, mock portfolios, email preferences, and
-- metal price reference data used for AuEq normalization.

set check_function_bodies = off;

-- =============================================================================
-- ENUMS
-- =============================================================================

create type exchange_code as enum ('TSX', 'TSXV', 'CSE');

create type release_parse_status as enum (
  'pending',         -- queued for scrape/parse
  'scraped',         -- raw text captured, awaiting LLM extraction
  'parsed',          -- successfully extracted intercepts
  'no_intercepts',   -- parsed but no drill results found
  'needs_review',    -- low confidence, flagged for human
  'failed'           -- unrecoverable error
);

-- =============================================================================
-- COMPANIES
-- =============================================================================

create table public.companies (
  id                  uuid primary key default gen_random_uuid(),
  ticker              text not null,
  exchange            exchange_code not null,
  name                text not null,
  sedar_issuer_id     text unique,
  primary_commodity   text,
  commodities         text[] default '{}',
  market_cap_cad      bigint,
  shares_outstanding  bigint,
  website             text,
  description         text,
  logo_url            text,
  is_active           boolean not null default true,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (exchange, ticker)
);

create index companies_primary_commodity_idx on public.companies (primary_commodity);
create index companies_market_cap_idx on public.companies (market_cap_cad);

-- =============================================================================
-- PRESS RELEASES (SEDAR+ news releases)
-- =============================================================================

create table public.press_releases (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references public.companies(id) on delete cascade,
  sedar_url         text not null unique,
  title             text not null,
  published_at      timestamptz not null,
  raw_text          text,
  parse_status      release_parse_status not null default 'pending',
  parsed_at         timestamptz,
  parse_error       text,
  has_drill_results boolean,
  created_at        timestamptz not null default now()
);

create index press_releases_company_published_idx
  on public.press_releases (company_id, published_at desc);
create index press_releases_status_idx
  on public.press_releases (parse_status, published_at desc);
create index press_releases_published_idx
  on public.press_releases (published_at desc);

-- =============================================================================
-- DRILL INTERCEPTS (extracted by LLM)
-- =============================================================================

create table public.drill_intercepts (
  id                       uuid primary key default gen_random_uuid(),
  press_release_id         uuid not null references public.press_releases(id) on delete cascade,
  company_id               uuid not null references public.companies(id) on delete cascade,
  hole_id                  text,
  project_name             text,
  from_m                   numeric(10, 2),
  to_m                     numeric(10, 2),
  width_m                  numeric(10, 2),
  true_width_m             numeric(10, 2),
  commodity                text not null,
  grade                    numeric(14, 4) not null,
  grade_unit               text not null,           -- 'g/t', '%', 'ppm', 'oz/t'
  au_eq_g_t                numeric(14, 4),          -- normalized gold-equivalent
  grade_x_width            numeric(14, 4),          -- grade * width (per commodity unit)
  confidence               numeric(3, 2),           -- 0.00 - 1.00 from LLM
  needs_review             boolean not null default false,
  extraction_notes         text,
  intercept_published_at   timestamptz not null,    -- denormalized for fast leaderboard queries
  ore_score                numeric(8, 2),           -- composite score, recomputed daily
  created_at               timestamptz not null default now()
);

create index drill_intercepts_published_score_idx
  on public.drill_intercepts (intercept_published_at desc, ore_score desc);
create index drill_intercepts_commodity_published_idx
  on public.drill_intercepts (commodity, intercept_published_at desc, ore_score desc);
create index drill_intercepts_company_published_idx
  on public.drill_intercepts (company_id, intercept_published_at desc);
create index drill_intercepts_review_idx
  on public.drill_intercepts (needs_review) where needs_review = true;

-- =============================================================================
-- STOCK PRICES (daily OHLCV)
-- =============================================================================

create table public.stock_prices (
  company_id  uuid not null references public.companies(id) on delete cascade,
  date        date not null,
  open        numeric(12, 4),
  high        numeric(12, 4),
  low         numeric(12, 4),
  close       numeric(12, 4),
  volume      bigint,
  primary key (company_id, date)
);

create index stock_prices_company_date_desc_idx
  on public.stock_prices (company_id, date desc);

-- =============================================================================
-- METAL PRICES (used to compute AuEq)
-- =============================================================================

create table public.metal_prices (
  commodity   text primary key,
  price_usd   numeric(14, 4) not null,
  unit        text not null,             -- 'oz', 'lb', 'tonne'
  source      text,
  updated_at  timestamptz not null default now()
);

-- =============================================================================
-- USER FEATURES (user_id is the Clerk user id; auth handled outside Supabase)
-- =============================================================================

create table public.watchlists (
  id          uuid primary key default gen_random_uuid(),
  user_id     text not null,
  company_id  uuid not null references public.companies(id) on delete cascade,
  created_at  timestamptz not null default now(),
  unique (user_id, company_id)
);

create index watchlists_user_idx on public.watchlists (user_id);

create table public.mock_portfolios (
  id          uuid primary key default gen_random_uuid(),
  user_id     text not null,
  name        text not null,
  created_at  timestamptz not null default now()
);

create index mock_portfolios_user_idx on public.mock_portfolios (user_id);

create table public.mock_portfolio_positions (
  id            uuid primary key default gen_random_uuid(),
  portfolio_id  uuid not null references public.mock_portfolios(id) on delete cascade,
  company_id    uuid not null references public.companies(id) on delete cascade,
  shares        numeric(18, 4) not null check (shares > 0),
  buy_price     numeric(12, 4) not null check (buy_price > 0),
  buy_date      date not null,
  created_at    timestamptz not null default now()
);

create index mock_portfolio_positions_portfolio_idx
  on public.mock_portfolio_positions (portfolio_id);

create table public.email_preferences (
  user_id                 text primary key,
  email                   text not null,
  daily_digest_enabled    boolean not null default false,
  last_digest_sent_at     timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

-- =============================================================================
-- TRIGGERS: maintain updated_at
-- =============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger companies_set_updated_at
  before update on public.companies
  for each row execute function public.set_updated_at();

create trigger email_preferences_set_updated_at
  before update on public.email_preferences
  for each row execute function public.set_updated_at();

-- =============================================================================
-- ROW LEVEL SECURITY
-- Public-read tables (companies, releases, intercepts, prices, metal_prices)
-- have RLS disabled; user-scoped tables enforce ownership via the
-- `request.jwt.claims` Clerk integration we'll wire in Phase 5.
-- =============================================================================

alter table public.watchlists                 enable row level security;
alter table public.mock_portfolios            enable row level security;
alter table public.mock_portfolio_positions   enable row level security;
alter table public.email_preferences          enable row level security;

-- Placeholder policies: no public access until the API layer (running with the
-- service role key) brokers requests on behalf of the authenticated Clerk user.
-- We deliberately do NOT add `using (true)` policies here.
