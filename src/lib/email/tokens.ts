import { createHmac, timingSafeEqual } from "node:crypto";
import { getEmailEnv } from "@/lib/env";

// One-click unsubscribe tokens.
//
// Goals:
//   - Anyone clicking the link in an email can opt out without signing in.
//   - Tokens can't be forged by someone who doesn't know the secret.
//   - Tokens don't expire — an opt-out link should keep working forever.
//   - Tokens are stable per-user so we can dedupe.
//
// Format: base64url(userId) + "." + base64url(HMAC-SHA256(userId, secret))
// This is effectively a non-rotating JWT without the needless bulk.

function b64urlEncode(data: Buffer | string): string {
  const buf = typeof data === "string" ? Buffer.from(data, "utf8") : data;
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function b64urlDecode(value: string): Buffer {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const pad = padded.length % 4 === 0 ? 0 : 4 - (padded.length % 4);
  return Buffer.from(padded + "=".repeat(pad), "base64");
}

function sign(userId: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(userId).digest();
}

export function createUnsubscribeToken(userId: string): string {
  const { unsubscribeSecret } = getEmailEnv();
  const signature = sign(userId, unsubscribeSecret);
  return `${b64urlEncode(userId)}.${b64urlEncode(signature)}`;
}

export function verifyUnsubscribeToken(token: string): string | null {
  try {
    const [idPart, sigPart] = token.split(".");
    if (!idPart || !sigPart) return null;
    const userId = b64urlDecode(idPart).toString("utf8");
    if (!userId) return null;

    const { unsubscribeSecret } = getEmailEnv();
    const expected = sign(userId, unsubscribeSecret);
    const given = b64urlDecode(sigPart);
    if (given.length !== expected.length) return null;
    if (!timingSafeEqual(given, expected)) return null;

    return userId;
  } catch {
    return null;
  }
}

export function buildUnsubscribeUrl(userId: string): string {
  const { siteUrl } = getEmailEnv();
  const token = createUnsubscribeToken(userId);
  return `${siteUrl.replace(/\/$/, "")}/unsubscribe?token=${encodeURIComponent(token)}`;
}
