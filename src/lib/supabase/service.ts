import { createClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/types";

// Privileged Supabase client. Bypasses Row Level Security via the service
// role key. ONLY import this in code paths that run server-side and never
// reach the client bundle (cron handlers, Route Handlers behind auth, etc.).
//
// Never expose the service role key to the browser.
export function createSupabaseServiceRoleClient() {
  const env = getServerEnv();
  return createClient<Database>(env.supabaseUrl, env.supabaseServiceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
