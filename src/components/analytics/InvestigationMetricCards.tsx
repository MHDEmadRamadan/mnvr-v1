"use client";

import type { AnalyticsDrill } from "@/types/analytics";
import { AnalyticsTrustBadge } from "@/components/analytics/AnalyticsTrustBadge";
import { dashboardPanel } from "@/components/issues/dashboard-ui";
import type { AnalyticsTrust } from "@/types/analytics";

type Metric = {
  id: string;
  label: string;
  value: string | number;
  subtitle?: string;
  trust: AnalyticsTrust;
  trustNote?: string;
  drill: AnalyticsDrill;
};

type Props = {
  metrics: Metric[];
  loading?: boolean;
  onSelect: (drill: AnalyticsDrill) => void;
};

export function InvestigationMetricCards({ metrics, loading, onSelect }: Props) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {metrics.map((m) => (
        <button
          key={m.id}
          type="button"
          disabled={loading}
          onClick={() => onSelect(m.drill)}
          className={`${dashboardPanel} border-l-4 border-l-zinc-900 p-4 text-left transition hover:bg-zinc-50 disabled:opacity-60 dark:border-l-zinc-100 dark:hover:bg-zinc-800/40`}
        >
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              {m.label}
            </span>
            <AnalyticsTrustBadge trust={m.trust} note={m.trustNote} />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
            {typeof m.value === "number" ? m.value.toLocaleString() : m.value}
          </div>
          {m.subtitle ? (
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{m.subtitle}</p>
          ) : null}
          <p className="mt-3 text-xs font-medium text-blue-700 dark:text-blue-300">
            View underlying records →
          </p>
        </button>
      ))}
    </div>
  );
}
