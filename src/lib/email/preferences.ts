"use server";

import { revalidatePath } from "next/cache";
import { requireUserId, getCurrentUserProfile } from "@/lib/auth";
import { createSupabaseServiceRoleClient } from "@/lib/supabase/service";

// Email preference state lives in the `email_preferences` table.
// Single row per Clerk user. `email` is populated from Clerk at opt-in time
// so the digest cron doesn't have to make a Clerk API call per user.

export interface EmailPreference {
  user_id: string;
  email: string;
  daily_digest_enabled: boolean;
  last_digest_sent_at: string | null;
  updated_at: string;
}

export async function getMyEmailPreference(): Promise<EmailPreference | null> {
  const userId = await requireUserId();
  return getEmailPreferenceById(userId);
}

export async function getEmailPreferenceById(
  userId: string,
): Promise<EmailPreference | null> {
  const client = createSupabaseServiceRoleClient();
  const { data, error } = await client
    .from("email_preferences")
    .select("user_id, email, daily_digest_enabled, last_digest_sent_at, updated_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    console.error("getEmailPreferenceById failed", error);
    return null;
  }
  return (data as EmailPreference | null) ?? null;
}

/** Upsert the preference row for the authenticated user. */
export async function setDigestEnabledAction(
  enabled: boolean,
): Promise<{ enabled: boolean; email: string }> {
  const userId = await requireUserId();
  const profile = await getCurrentUserProfile();
  const email =
    profile?.primaryEmailAddress?.emailAddress ??
    profile?.emailAddresses?.[0]?.emailAddress ??
    null;

  if (!email) {
    throw new Error(
      "Your Clerk account doesn't have an email on file. Add one to your profile first.",
    );
  }

  const client = createSupabaseServiceRoleClient();
  const { error } = await client
    .from("email_preferences")
    .upsert(
      {
        user_id: userId,
        email,
        daily_digest_enabled: enabled,
      },
      { onConflict: "user_id" },
    );
  if (error) throw error;

  revalidatePath("/settings");
  return { enabled, email };
}

/**
 * Unsubscribe without authentication. Used by the one-click link inside
 * digest emails — the caller has already verified the signed token.
 */
export async function disableDigestByUserId(userId: string): Promise<void> {
  const client = createSupabaseServiceRoleClient();
  const { error } = await client
    .from("email_preferences")
    .update({ daily_digest_enabled: false })
    .eq("user_id", userId);
  if (error) throw error;
}
