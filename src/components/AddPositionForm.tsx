"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addPositionAction } from "@/lib/portfolios";
import type { ExchangeCode } from "@/lib/pipeline/types";

export interface AddPositionFormProps {
  portfolioId: string;
}

export function AddPositionForm({ portfolioId }: AddPositionFormProps) {
  const [ticker, setTicker] = useState("");
  const [exchange, setExchange] = useState<ExchangeCode>("TSXV");
  const [shares, setShares] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        const sharesNum = Number(shares);
        startTransition(async () => {
          try {
            await addPositionAction({
              portfolioId,
              ticker,
              exchange,
              shares: sharesNum,
            });
            setTicker("");
            setShares("");
            router.refresh();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Failed to add.");
          }
        });
      }}
      className="border border-[--color-border] rounded-lg p-3 bg-[--color-muted]/40 space-y-2"
    >
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        <input
          type="text"
          placeholder="Ticker"
          required
          maxLength={10}
          value={ticker}
          onChange={(e) => setTicker(e.target.value.toUpperCase())}
          disabled={isPending}
          className="col-span-2 sm:col-span-2 bg-[--color-background] border border-[--color-border] rounded-md px-3 py-2 text-sm font-mono placeholder:text-neutral-600 focus:outline-none focus:border-[--color-accent]"
        />
        <select
          value={exchange}
          onChange={(e) => setExchange(e.target.value as ExchangeCode)}
          disabled={isPending}
          className="bg-[--color-background] border border-[--color-border] rounded-md px-3 py-2 text-sm focus:outline-none focus:border-[--color-accent]"
        >
          <option value="TSX">TSX</option>
          <option value="TSXV">TSX-V</option>
          <option value="CSE">CSE</option>
        </select>
        <input
          type="number"
          step="any"
          min="0.0001"
          placeholder="Shares"
          required
          value={shares}
          onChange={(e) => setShares(e.target.value)}
          disabled={isPending}
          className="bg-[--color-background] border border-[--color-border] rounded-md px-3 py-2 text-sm font-mono placeholder:text-neutral-600 focus:outline-none focus:border-[--color-accent]"
        />
        <button
          type="submit"
          disabled={isPending || !ticker || !shares}
          className="bg-[--color-accent] text-black text-sm font-medium rounded-md hover:bg-[--color-accent]/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {isPending ? "Adding…" : "Add"}
        </button>
      </div>
      <p className="text-[11px] text-neutral-500">
        Opens at the current market price. No backdating.
      </p>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
