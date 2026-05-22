"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  deletePortfolioAction,
  deletePositionAction,
} from "@/lib/portfolios";

function DestructiveButton({
  onRun,
  confirmText,
  label,
  className,
}: {
  onRun: () => Promise<void>;
  confirmText: string;
  label: string;
  className?: string;
}) {
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <button
      type="button"
      disabled={isPending}
      onClick={() => {
        if (!confirm(confirmText)) return;
        startTransition(async () => {
          try {
            await onRun();
            router.refresh();
          } catch (err) {
            alert(err instanceof Error ? err.message : "Delete failed.");
          }
        });
      }}
      className={
        className ??
        "text-xs text-neutral-500 hover:text-red-400 transition-colors disabled:opacity-50"
      }
    >
      {isPending ? "…" : label}
    </button>
  );
}

export function DeletePositionButton({ positionId }: { positionId: string }) {
  return (
    <DestructiveButton
      onRun={() => deletePositionAction(positionId)}
      confirmText="Remove this position?"
      label="Remove"
    />
  );
}

export function DeletePortfolioButton({
  portfolioId,
}: {
  portfolioId: string;
}) {
  return (
    <DestructiveButton
      onRun={() => deletePortfolioAction(portfolioId)}
      confirmText="Delete this portfolio and all its positions? This can't be undone."
      label="Delete portfolio"
      className="text-xs text-neutral-500 hover:text-red-400 transition-colors disabled:opacity-50"
    />
  );
}
