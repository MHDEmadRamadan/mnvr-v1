"use client";

import type { FailureCategoryBreakdown } from "@/types/analytics";
import { dashboardPanel } from "@/components/issues/dashboard-ui";

type Props = {
  categories: FailureCategoryBreakdown[];
  loading: boolean;
  onSelect: (row: FailureCategoryBreakdown) => void;
};

export function FailureCategoryBreakdownPanel({ categories, loading, onSelect }: Props) {
  const max = Math.max(1, ...categories.map((c) => c.count));

  const ranked = [...categories].sort((a, b) => b.count - a.count);

  return (
    <section className={`${dashboardPanel} p-4`}>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">Failure categories</h2>
          <p className="mt-1 text-xs text-ink-muted">
            One issue can count in more than one category. Choose a category to see its records.</p>
        </div>
      </div>

      <ul className="mt-4 space-y-3">
        {ranked.map((row) => {
          const width = loading ? 0 : Math.round((row.count / max) * 100);
          return (
            <li key={row.field}>
              <button
                type="button"
                onClick={() => onSelect(row)}
                disabled={loading}
                className="group flex w-full items-center gap-3 rounded-lg px-1 py-1 text-left hover:bg-subtle disabled:opacity-60"
              >
                <span className="w-24 shrink-0 text-sm font-semibold text-ink">
                  {row.label}
                </span>
                <span className="relative h-8 min-w-0 flex-1 overflow-hidden rounded-md bg-hover">
                  <span
                    className="absolute inset-y-0 left-0 bg-accent transition-all group-hover:bg-accent-strong"
                    style={{ width: `${width}%` }}
                  />
                </span>
                <span className="w-16 shrink-0 text-right text-lg font-semibold tabular-nums text-accent underline-offset-2 group-hover:underline">
                  {loading ? "…" : row.count.toLocaleString()}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
