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

  return (
    <section className={`${dashboardPanel} p-4`}>
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Failure Categories</h2>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Issues with a non-empty value in each component field. Click a count to open the result set.
          </p>
        </div>
      </div>

      <ul className="mt-4 space-y-3">
        {categories.map((row) => {
          const width = loading ? 0 : Math.round((row.count / max) * 100);
          return (
            <li key={row.field}>
              <button
                type="button"
                onClick={() => onSelect(row)}
                disabled={loading}
                className="group flex w-full items-center gap-3 rounded-lg px-1 py-1 text-left hover:bg-zinc-50 disabled:opacity-60 dark:hover:bg-zinc-800/40"
              >
                <span className="w-14 shrink-0 text-sm font-semibold text-zinc-800 dark:text-zinc-100">
                  {row.label}
                </span>
                <span className="relative h-8 min-w-0 flex-1 overflow-hidden rounded-md bg-zinc-100 dark:bg-zinc-800">
                  <span
                    className="absolute inset-y-0 left-0 bg-zinc-900/80 transition-all group-hover:bg-zinc-900 dark:bg-zinc-100/80 dark:group-hover:bg-zinc-100"
                    style={{ width: `${width}%` }}
                  />
                </span>
                <span className="w-16 shrink-0 text-right text-lg font-semibold tabular-nums text-blue-700 underline-offset-2 group-hover:underline dark:text-blue-300">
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
