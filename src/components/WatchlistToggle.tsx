"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toggleWatchlistAction } from "@/lib/watchlist";

export interface WatchlistToggleProps {
  companyId: string;
  initialWatched: boolean;
  signedIn: boolean;
}

export function WatchlistToggle({
  companyId,
  initialWatched,
  signedIn,
}: WatchlistToggleProps) {
  const [watched, setWatched] = useState(initialWatched);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  if (!signedIn) {
    return (
      <button
        type="button"
        onClick={() => router.push("/sign-in")}
        className="px-3 py-1.5 rounded-md border border-[--color-border] text-xs text-neutral-300 hover:bg-[--color-muted] transition-colors"
      >
        + Watchlist
        <span className="ml-1.5 text-[10px] uppercase tracking-wider text-neutral-500">
          Sign in
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={isPending}
      onClick={() => {
        startTransition(async () => {
          const result = await toggleWatchlistAction(companyId, watched);
          setWatched(result.watched);
        });
      }}
      className={
        "px-3 py-1.5 rounded-md text-xs transition-colors border " +
        (watched
          ? "bg-[--color-accent]/15 text-[--color-accent] border-[--color-accent]/40 hover:bg-[--color-accent]/25"
          : "text-neutral-300 border-[--color-border] hover:bg-[--color-muted]") +
        (isPending ? " opacity-60 cursor-wait" : "")
      }
    >
      {watched ? "★ Watching" : "+ Watchlist"}
    </button>
  );
}
