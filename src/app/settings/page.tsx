import { requireUserId, getCurrentUserProfile } from "@/lib/auth";
import { getEmailPreferenceById } from "@/lib/email/preferences";
import { DigestOptInToggle } from "@/components/DigestOptInToggle";

export const dynamic = "force-dynamic";
export const metadata = { title: "Settings · OreCharts" };

export default async function SettingsPage() {
  const userId = await requireUserId();
  const [pref, profile] = await Promise.all([
    getEmailPreferenceById(userId),
    getCurrentUserProfile(),
  ]);

  const clerkEmail =
    profile?.primaryEmailAddress?.emailAddress ??
    profile?.emailAddresses?.[0]?.emailAddress ??
    null;
  const email = pref?.email ?? clerkEmail;

  return (
    <div className="space-y-8 max-w-2xl">
      <header>
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
          Settings
        </h1>
        <p className="text-sm text-neutral-400 mt-1">
          Manage email notifications and account preferences.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-xs uppercase tracking-wider text-neutral-500">
          Email
        </h2>
        <div className="border border-[--color-border] rounded-xl p-4 bg-[--color-muted]/30">
          <DigestOptInToggle
            initialEnabled={pref?.daily_digest_enabled ?? false}
            email={email}
          />
          {pref?.last_digest_sent_at && (
            <p className="text-[11px] text-neutral-600 mt-3 pl-14">
              Last digest sent{" "}
              {new Date(pref.last_digest_sent_at).toLocaleString("en-CA")}.
            </p>
          )}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xs uppercase tracking-wider text-neutral-500">
          Account
        </h2>
        <div className="border border-[--color-border] rounded-xl p-4 bg-[--color-muted]/30 text-sm">
          <div className="text-neutral-400">
            Signed in as{" "}
            <span className="font-mono text-neutral-200">
              {clerkEmail ?? "(no email)"}
            </span>
          </div>
          <p className="text-xs text-neutral-500 mt-2">
            To change your email or sign out, use the avatar menu in the top
            right corner.
          </p>
        </div>
      </section>
    </div>
  );
}
