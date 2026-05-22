import { auth, currentUser } from "@clerk/nextjs/server";
import { notFound, redirect } from "next/navigation";

// Auth helpers used everywhere server-side. All user-scoped DB writes MUST
// call `requireUser()` or `requireUserId()` and trust the returned userId as
// the row owner — NEVER accept a user id from client input.

export async function getUserId(): Promise<string | null> {
  const { userId } = await auth();
  return userId ?? null;
}

/**
 * Return the Clerk user id for server components / route handlers that are
 * allowed to be unauthenticated. Use for conditional UI (e.g. showing a
 * watchlist button when signed in, or a sign-in prompt otherwise).
 */
export async function getOptionalUserId(): Promise<string | null> {
  return getUserId();
}

/**
 * Return the Clerk user id, redirecting to sign-in if no session exists.
 * Protected routes also go through the Clerk middleware, but server actions
 * triggered from public pages call this as defense-in-depth.
 */
export async function requireUserId(): Promise<string> {
  const userId = await getUserId();
  if (!userId) redirect("/sign-in");
  return userId;
}

/**
 * Return the current Clerk user (full profile) or null. Used when we need
 * the user's email for the email_preferences table.
 */
export async function getCurrentUserProfile() {
  const user = await currentUser();
  return user;
}

// ===========================================================================
// Admin gating (decisions.md row 21)
// ---------------------------------------------------------------------------
// Simple email allow-list via the ADMIN_EMAILS env var (comma-separated).
// Good enough until we need real roles. Admin-only surfaces today are:
//   - /admin/promo-firms (firm-level IR / marketing aggregates)
// ===========================================================================

function getAdminEmails(): Set<string> {
  const raw = process.env.ADMIN_EMAILS ?? "";
  return new Set(
    raw
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean),
  );
}

export async function isCurrentUserAdmin(): Promise<boolean> {
  const admins = getAdminEmails();
  if (admins.size === 0) return false;
  const user = await currentUser();
  if (!user) return false;
  const emails = user.emailAddresses.map((e) =>
    e.emailAddress.trim().toLowerCase(),
  );
  return emails.some((e) => admins.has(e));
}

/**
 * Reject non-admins with a 404 (rather than 403) so admin surfaces are
 * indistinguishable from missing routes to signed-in non-admins.
 */
export async function requireAdmin(): Promise<string> {
  const userId = await requireUserId();
  const admin = await isCurrentUserAdmin();
  if (!admin) notFound();
  return userId;
}
