import { Resend } from "resend";
import { getEmailEnv } from "@/lib/env";

// Single Resend client per Node process.
let cached: Resend | null = null;

export function getResend(): Resend {
  if (cached) return cached;
  const env = getEmailEnv();
  cached = new Resend(env.resendApiKey);
  return cached;
}

export interface SendEmailArgs {
  to: string;
  subject: string;
  html: string;
  /** Optional plaintext fallback. Improves inbox placement. */
  text?: string;
  /**
   * RFC 8058 one-click unsubscribe URL. Resend / Gmail automatically surface
   * this as the "Unsubscribe" header action in the inbox UI.
   */
  listUnsubscribeUrl?: string;
}

export async function sendEmail(args: SendEmailArgs): Promise<{ id: string }> {
  const env = getEmailEnv();
  const resend = getResend();

  const headers: Record<string, string> = {};
  if (args.listUnsubscribeUrl) {
    headers["List-Unsubscribe"] = `<${args.listUnsubscribeUrl}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }

  const result = await resend.emails.send({
    from: env.fromEmail,
    to: args.to,
    subject: args.subject,
    html: args.html,
    text: args.text,
    headers,
  });

  if (result.error) {
    throw new Error(
      `Resend send failed: ${result.error.message ?? JSON.stringify(result.error)}`,
    );
  }
  return { id: result.data?.id ?? "unknown" };
}
