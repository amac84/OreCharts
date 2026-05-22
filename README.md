# OreCharts

The daily leaderboard for Canadian junior mining drill results.

OreCharts scrapes SEDAR+ news releases, uses an LLM to extract drill intercept
data (hole, width, grade, commodity), normalizes everything to a
gold-equivalent (AuEq) basis, and ranks the day's best results. Investors get
a free public leaderboard plus optional accounts for watchlists, mock
portfolios, and a daily digest email.

## Stack

- **Framework:** Next.js 15 (App Router, TypeScript, Turbopack)
- **Styling:** Tailwind CSS v4
- **Database / Auth backend:** Supabase (Postgres)
- **User auth:** Clerk (email magic link) — Phase 5
- **Scraping:** Firecrawl — Phase 2
- **LLM extraction:** OpenAI / Anthropic — Phase 2
- **Stock data:** Polygon.io (pending TSX-V coverage verification) — Phase 4
- **Email digests:** Resend — Phase 6
- **Hosting:** Vercel (with cron jobs for the morning digest)

## Build phases

Each phase is independently shippable.

1. **Phase 1 — Foundation (this commit).** Next.js scaffold, Supabase schema,
   Supabase client wrappers, env scaffolding, Vercel cron entry point, landing
   page placeholder.
2. **Phase 2 — Data pipeline.** SEDAR+ scraper (Firecrawl), LLM-based drill
   intercept extractor, AuEq + OreScore computation, morning cron job.
3. **Phase 3 — Public leaderboard.** AuEq overall leaderboard plus
   per-commodity sub-leaderboards. Server-rendered, no auth required.
4. **Phase 4 — Company profile pages.** Per-company stock chart (Polygon.io)
   plus historical drill results we've parsed.
5. **Phase 5 — Accounts.** Clerk magic-link auth, watchlists, mock portfolios.
6. **Phase 6 — Daily digest email.** User opt-in, sent by morning cron via
   Resend.

## Local development

### 1. Install dependencies

```bash
npm install
```

### 2. Environment variables

```bash
cp .env.example .env.local
```

Phase 1 only requires Supabase + `CRON_SECRET`. Other keys can stay blank
until their phase lands.

### 3. Database

Two options for Supabase:

- **Hosted (recommended):** create a project at
  [supabase.com](https://supabase.com), grab the project URL + anon key +
  service role key for `.env.local`, then apply the migration:

  ```bash
  npx supabase link --project-ref <your-ref>
  npx supabase db push
  ```

- **Local:** run Supabase locally and apply migrations:

  ```bash
  npx supabase start
  npx supabase db reset
  ```

Migrations live in `supabase/migrations/`. Local seed data lives in
`supabase/seed.sql`.

### 4. Run the app

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### 5. Verify the cron endpoint

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/digest
```

## Project structure

```
src/
  app/
    api/cron/digest/route.ts   # Morning digest cron entry point
    layout.tsx                  # Root layout
    page.tsx                    # Landing page
    globals.css                 # Tailwind + theme tokens
  lib/
    env.ts                      # Centralized env access
    supabase/
      browser.ts                # Browser-side Supabase client
      server.ts                 # Server-side Supabase client (cookies)
      service.ts                # Service-role Supabase client (bypass RLS)
      types.ts                  # Database type stub (regenerate via Supabase CLI)
supabase/
  migrations/                   # SQL migrations (timestamped)
  seed.sql                      # Local dev seed data
vercel.json                     # Cron schedule
```

## Decision log

The decisions that shaped this codebase are documented in
[`docs/decisions.md`](docs/decisions.md). Read this before proposing
architectural changes.
