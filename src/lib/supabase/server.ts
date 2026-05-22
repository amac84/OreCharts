import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getServerEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/types";

// Server-side Supabase client used inside Server Components, Route Handlers,
// and Server Actions. Reads/writes the auth cookie so anon users get a
// consistent session. For privileged jobs (cron, scrapers) use
// `createSupabaseServiceRoleClient` instead.
export async function createSupabaseServerClient() {
  const env = getServerEnv();
  const cookieStore = await cookies();

  return createServerClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // The `setAll` method was called from a Server Component.
          // Safe to ignore if middleware refreshes sessions, which we'll
          // wire up in Phase 5 alongside Clerk.
        }
      },
    },
  });
}
