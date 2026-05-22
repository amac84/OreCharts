# OreCharts decision log

This file records the product and architecture decisions made during initial
scoping. New work that contradicts a decision here requires explicit approval
to avoid scope creep.

| # | Decision | Choice |
|---|---|---|
| 1 | Primary user | Casual investor growing into semi-professional |
| 2 | Geographic scope | Canada only (TSX, TSX-V, CSE) |
| 3 | Hero feature | Drill result leaderboard |
| 4 | Ranking system | AuEq overall leaderboard + per-commodity sub-leaderboards |
| 5 | Data parsing | Firecrawl scrape + LLM extraction (with human review queue) |
| 6 | Data freshness | Daily morning digest (cron at ~6am and ~8am ET) |
| 7 | Stock data | Polygon.io (verify TSX-V coverage; kun.pro is alternative) |
| 8 | Auth | Clerk, email magic link only |
| 9 | Monetization | Free, no paywall |
| 10 | Composite score | OreScore = grade-x-width × market-cap-context × price-action |
| 11 | Tech stack | Next.js 15 + Supabase (Postgres) + Vercel |
| 12 | Mock portfolios | Buy at current price, track forward (no backdating) |
| 13 | Company pages | Yes — included at MVP |
| 14 | Filing scope | News Releases only (no NI 43-101 technical reports) |
| 15 | Email notifications | Daily digest, user opt-in |
| 16 | Name | OreCharts |
| 17 | Promo tracking — what we capture | Hard disclosures only: TSXV/CSE marketing + IR engagement contracts extracted from news releases. No LLM tone scoring, no subjective "hype score." |
| 18 | Promo tracking — effect on OreScore | None. OreScore measures geology + market-cap context only. Promo metrics are shown side-by-side, never folded into the ranking. |
| 19 | Promo tracking — public vs admin | Per-issuer disclosures and derived exposure metrics (active engagements, 90-day spend) are public. Firm-level aggregates (list of all issuers a given IR firm is working with, total spend per firm) are admin-only. |
| 20 | Promo tracking — synthesized score | No "PromoScore" in v1. Raw exposure metrics only. Revisit once we have ≥6 months of data and can correlate against price action. |
| 21 | Admin gating | `ADMIN_EMAILS` env var, checked against the signed-in Clerk user's emails. Good enough until we need real roles. |

## Build phases

1. Foundation (scaffold, schema, env, cron entry point) — **Phase 1**
2. Data pipeline (scraper, extractor, OreScore, cron) — Phase 2
3. Public leaderboard UI — Phase 3
4. Company profile pages + stock charts — Phase 4
5. Accounts + watchlists + mock portfolios — Phase 5
6. Daily digest email — Phase 6
7. Promo Watch (hard disclosure capture + public feed + admin firm aggregates) — Phase 7

## Out of scope (v1)

- Non-Canadian exchanges (ASX, OTC)
- NI 43-101 technical report parsing
- Real-time / sub-daily updates
- Paid tiers
- Mobile native apps
- Push notifications
- Backdated mock portfolio entries
- LLM tone scoring / "hype" detection — see decision 17
- Social-media / newsletter / paid-stock-promotion website monitoring (separate product if ever pursued)
- Editorial labeling of IR firms ("known promoter" etc.) — legal review needed before we ever touch that
