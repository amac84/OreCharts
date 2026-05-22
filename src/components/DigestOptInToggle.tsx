"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setDigestEnabledAction } from "@/lib/email/preferences";

export interface DigestOptInToggleProps {
  initialEnabled: boolean;
  email: string | null;
}

export function DigestOptInToggle({
  initialEnabled,
  email,
}: DigestOptInToggleProps) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <div className="space-y-2">
      <label className="flex items-start gap-3 cursor-pointer group">
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          disabled={isPending}
          onClick={() => {
            setError(null);
            const next = !enabled;
            setEnabled(next);
            startTransition(async () => {
              try {
                await setDigestEnabledAction(next);
                router.refresh();
              } catch (err) {
                setEnabled(!next);
                setError(err instanceof Error ? err.message : "Update failed.");
              }
            });
          }}
          className={
            "mt-0.5 relative shrink-0 inline-flex h-6 w-11 rounded-full border transition-colors " +
            (enabled
              ? "bg-[--color-accent]/30 border-[--color-accent]"
              : "bg-[--color-muted] border-[--color-border]") +
            (isPending ? " opacity-60 cursor-wait" : "")
          }
        >
          <span
            className={
              "absolute top-0.5 left-0.5 size-5 rounded-full transition-transform " +
              (enabled
                ? "translate-x-5 bg-[--color-accent]"
                : "bg-neutral-500")
            }
          />
        </button>
        <div className="flex-1">
          <div className="text-sm font-medium text-neutral-100">
            Daily watchlist digest
          </div>
          <div className="text-xs text-neutral-500 mt-0.5 leading-relaxed">
            One email per morning (≈10 a.m. ET) summarizing drill results from
            companies on your watchlist, ranked by OreScore. Sent only on days
            that have results — no empty emails.
          </div>
          {email && (
            <div className="text-xs text-neutral-600 mt-1 font-mono">
              Sent to {email}
            </div>
          )}
        </div>
      </label>
      {error && <p className="text-xs text-red-400 pl-14">{error}</p>}
    </div>
  );
}
