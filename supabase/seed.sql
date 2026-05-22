-- Seed data for local development.
-- Initial metal prices (placeholders - replaced by daily Polygon job in Phase 2).

insert into public.metal_prices (commodity, price_usd, unit, source) values
  ('gold',       2400.00, 'oz',    'seed'),
  ('silver',       30.00, 'oz',    'seed'),
  ('copper',        4.20, 'lb',    'seed'),
  ('zinc',          1.30, 'lb',    'seed'),
  ('lead',          0.95, 'lb',    'seed'),
  ('nickel',        8.00, 'lb',    'seed'),
  ('uranium',      85.00, 'lb',    'seed'),
  ('platinum',    950.00, 'oz',    'seed'),
  ('palladium',   950.00, 'oz',    'seed'),
  ('cobalt',       15.00, 'lb',    'seed'),
  ('lithium',   14000.00, 'tonne', 'seed'),
  ('molybdenum',   22.00, 'lb',    'seed'),
  ('tin',          15.00, 'lb',    'seed'),
  ('tungsten',     18.00, 'lb',    'seed'),
  ('antimony',      7.00, 'lb',    'seed'),
  ('iron',        120.00, 'tonne', 'seed')
on conflict (commodity) do nothing;
