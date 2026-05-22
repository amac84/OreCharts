import { NextResponse } from "next/server";
import { verifyUnsubscribeToken } from "@/lib/email/tokens";
import { disableDigestByUserId } from "@/lib/email/preferences";

// Public unsubscribe endpoint.
//
// Handles two flows:
//   - GET  /unsubscribe?token=<signed>  — user clicked the link inside the
//     email body. We verify, opt out, then render a plain HTML confirmation.
//   - POST /unsubscribe?token=<signed>  — RFC 8058 one-click unsubscribe.
//     Gmail / Yahoo fire this when the user clicks "Unsubscribe" in the
//     inbox header. Expects `List-Unsubscribe=One-Click` in the form body
//     but we don't fail the request if it's missing.
//
// The route is unauthenticated by design — the token is the proof of
// identity. It's scoped strictly to toggling the digest opt-out and cannot
// be replayed to leak or modify any other data.

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const result = await unsubscribe(token);

  if (!result.ok) {
    return new Response(renderHtml("invalid"), {
      status: 400,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  return new Response(renderHtml("ok"), {
    status: 200,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

export async function POST(request: Request): Promise<Response> {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const result = await unsubscribe(token);
  if (!result.ok) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  return NextResponse.json({ ok: true });
}

async function unsubscribe(token: string): Promise<{ ok: boolean }> {
  const userId = verifyUnsubscribeToken(token);
  if (!userId) return { ok: false };
  try {
    await disableDigestByUserId(userId);
    return { ok: true };
  } catch (err) {
    console.error("unsubscribe failed", err);
    return { ok: false };
  }
}

// -------------------------------------------------------------------------
// Minimal confirmation page — kept as a string so we don't need to bring
// React rendering into the route handler.
// -------------------------------------------------------------------------

function renderHtml(state: "ok" | "invalid"): string {
  const ok = state === "ok";
  const title = ok
    ? "Unsubscribed from OreCharts digest"
    : "Unsubscribe link invalid";
  const heading = ok ? "You're unsubscribed." : "Link invalid or expired";
  const body = ok
    ? "You won't receive any more watchlist digest emails from OreCharts. " +
      "You can re-enable them any time from your settings."
    : "We couldn't verify this unsubscribe link. It may be malformed. " +
      "You can manage email preferences in your account settings.";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { margin: 0; min-height: 100vh; background: #0a0a0a; color: #ededed; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; display: flex; align-items: center; justify-content: center; }
    .card { max-width: 440px; padding: 28px 28px 24px; border: 1px solid #262626; border-radius: 12px; background: #141414; }
    h1 { margin: 0 0 10px; font-size: 20px; letter-spacing: -0.01em; }
    p { margin: 0 0 20px; font-size: 14px; line-height: 1.6; color: #a3a3a3; }
    .brand { font-size: 12px; color: #737373; margin-bottom: 16px; }
    .brand b { color: #ededed; font-weight: 600; }
    .brand span { color: #d4a017; }
    a { color: #d4a017; text-decoration: none; font-size: 13px; font-weight: 500; }
    a:hover { text-decoration: underline; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand"><b>Ore<span>Charts</span></b></div>
    <h1>${escapeHtml(heading)}</h1>
    <p>${escapeHtml(body)}</p>
    <a href="/">← Back to OreCharts</a>
  </div>
</body>
</html>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
