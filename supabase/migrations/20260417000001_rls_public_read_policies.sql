-- Public-read policies for the data tables.
-- Supabase requires RLS enabled on every PostgREST-exposed table. We want
-- companies/releases/intercepts/prices to be readable by anonymous visitors
-- but writable only by the service role (which bypasses RLS) used by the
-- pipeline and authenticated API routes.

alter table public.companies        enable row level security;
alter table public.press_releases   enable row level security;
alter table public.drill_intercepts enable row level security;
alter table public.stock_prices     enable row level security;
alter table public.metal_prices     enable row level security;

create policy "public read companies"
  on public.companies for select to anon, authenticated using (true);

create policy "public read press_releases"
  on public.press_releases for select to anon, authenticated using (true);

create policy "public read drill_intercepts"
  on public.drill_intercepts for select to anon, authenticated using (true);

create policy "public read stock_prices"
  on public.stock_prices for select to anon, authenticated using (true);

create policy "public read metal_prices"
  on public.metal_prices for select to anon, authenticated using (true);
