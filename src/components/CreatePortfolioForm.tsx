"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createPortfolioAction } from "@/lib/portfolios";

export function CreatePortfolioForm() {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        startTransition(async () => {
          try {
            const { id } = await createPortfolioAction(name);
            router.push(`/portfolios/${id}`);
            router.refresh();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to create.");
          }
        });
      }}
      className="flex flex-col sm:flex-row gap-2"
    >
      <input
        type="text"
        placeholder="e.g. Gold Watchlist Paper Trades"
        required
        maxLength={100}
        value={name}
        onChange={(e) => setName(e.target.value)}
        disabled={isPending}
        className="flex-1 bg-[--color-muted] border border-[--color-border] rounded-md px-3 py-2 text-sm placeholder:text-neutral-600 focus:outline-none focus:border-[--color-accent]"
      />
      <button
        type="submit"
        disabled={isPending || name.trim().length === 0}
        className="px-4 py-2 rounded-md bg-[--color-accent] text-black text-sm font-medium hover:bg-[--color-accent]/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
      >
        {isPending ? "Creating…" : "Create portfolio"}
      </button>
      {error && (
        <span className="text-xs text-red-400 self-center">{error}</span>
      )}
    </form>
  );
}
