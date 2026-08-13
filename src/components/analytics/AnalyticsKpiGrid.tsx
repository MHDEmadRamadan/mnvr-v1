"use client";

import type { AnalyticsKpiCard } from "@/types/analytics";
import { AnalyticsTrustBadge } from "@/components/analytics/AnalyticsTrustBadge";
import { dashboardPanel } from "@/components/issues/dashboard-ui";

type Props = {
  kpis: AnalyticsKpiCard[];
  loading: boolean;
  onSelect: (kpi: AnalyticsKpiCard) => void;
};

function formatValue(kpi: AnalyticsKpiCard): string {
  if (kpi.id === "mom" && kpi.trustNote?.includes("not available")) return "n/a";
  if (kpi.format === "percent") return `${kpi.value.toLocaleString()}%`;
  return kpi.value.toLocaleString();
}

export function AnalyticsKpiGrid({ kpis, loading, onSelect }: Props) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {kpis.map((kpi) => (
        <button
          key={kpi.id}
          type="button"
          onClick={() => onSelect(kpi)}
          disabled={loading}
          className={[
            dashboardPanel,
            "border-l-4 border-l-zinc-900 p-4 text-left transition hover:bg-zinc-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:opacity-60 dark:border-l-zinc-100 dark:hover:bg-zinc-800/50 dark:focus-visible:outline-zinc-100",
          ].join(" ")}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              {kpi.label}
            </div>
            <AnalyticsTrustBadge trust={kpi.trust} note={kpi.trustNote} />
          </div>
          <div className="mt-2 text-3xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
            {loading ? (
              <span className="inline-block h-9 w-20 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
            ) : (
              formatValue(kpi)
            )}
          </div>
          {kpi.subtitle ? (
            <p className="mt-2 line-clamp-2 text-xs text-zinc-500 dark:text-zinc-400">{kpi.subtitle}</p>
          ) : null}
          <p className="mt-3 text-xs font-medium text-blue-700 dark:text-blue-300">
            View underlying records →
          </p>
        </button>
      ))}
    </div>
  );
}
