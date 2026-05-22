// Centralized env access. Throws loudly on the server if a required variable
// is missing; client-side code only reads NEXT_PUBLIC_* values.

function required(name: string, value: string | undefined): string {
  if (!value || value.length === 0) {
    throw new Error(
      `Missing required environment variable: ${name}. ` +
        `See .env.example for the full list.`,
    );
  }
  return value;
}

export const publicEnv = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
};

export function getServerEnv() {
  return {
    supabaseUrl: required(
      "NEXT_PUBLIC_SUPABASE_URL",
      process.env.NEXT_PUBLIC_SUPABASE_URL,
    ),
    supabaseAnonKey: required(
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    ),
    supabaseServiceRoleKey: required(
      "SUPABASE_SERVICE_ROLE_KEY",
      process.env.SUPABASE_SERVICE_ROLE_KEY,
    ),
    cronSecret: required("CRON_SECRET", process.env.CRON_SECRET),
  };
}

// Pipeline keys are not required for the app to build/serve — only the
// digest cron path needs them. Validating lazily means routes outside the
// pipeline don't crash if the keys are unset in a bare deployment.
export function getPipelineEnv() {
  return {
    firecrawlApiKey: required(
      "FIRECRAWL_API_KEY",
      process.env.FIRECRAWL_API_KEY,
    ),
    openaiApiKey: required("OPENAI_API_KEY", process.env.OPENAI_API_KEY),
    extractorModel: process.env.OPENAI_EXTRACTOR_MODEL ?? "gpt-4o-mini",
  };
}

// Email keys are only needed inside the email digest code path + server
// actions that modify the opt-in state. Validating lazily keeps the rest of
// the app building on deployments without email enabled.
export function getEmailEnv() {
  return {
    resendApiKey: required("RESEND_API_KEY", process.env.RESEND_API_KEY),
    fromEmail: process.env.RESEND_FROM_EMAIL ?? "digest@orecharts.com",
    unsubscribeSecret: required(
      "EMAIL_UNSUBSCRIBE_SECRET",
      process.env.EMAIL_UNSUBSCRIBE_SECRET,
    ),
    /** Base URL used to build absolute links inside emails. */
    siteUrl:
      process.env.NEXT_PUBLIC_SITE_URL ??
      process.env.VERCEL_URL ??
      "http://localhost:3000",
  };
}
