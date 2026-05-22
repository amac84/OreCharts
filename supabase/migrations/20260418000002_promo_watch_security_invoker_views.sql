-- Flip Phase 7 views to `security_invoker = true` so they enforce the
-- querying user's RLS policies instead of the creator's. Supabase's security
-- advisor flags SECURITY DEFINER views as ERROR (lint 0010).
--
-- leaderboard_intercepts is included because migration
-- 20260418000001_promo_watch recreated it with the default (SECURITY DEFINER).
-- Fresh installs get this inline in 20260418000001; this follow-up only
-- matters for environments that already applied the original version.

alter view public.company_promo_exposure  set (security_invoker = true);
alter view public.firm_promo_aggregates    set (security_invoker = true);
alter view public.leaderboard_intercepts   set (security_invoker = true);
