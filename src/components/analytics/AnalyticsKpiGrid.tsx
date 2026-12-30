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
            "flex flex-col p-4 text-left transition hover:bg-subtle disabled:opacity-60",
          ].join(" ")}
        >
          <div className="flex w-full items-start justify-between gap-2">
            <div className="text-xs font-medium text-ink-muted">
              {kpi.label}
            </div>
            <AnalyticsTrustBadge trust={kpi.trust} note={kpi.trustNote} />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-ink">
            {loading ? (
              <span className="inline-block h-9 w-20 animate-pulse rounded bg-line" />
            ) : (
              formatValue(kpi)
            )}
          </div>
          {kpi.subtitle ? (
            <p className="mt-2 line-clamp-2 text-xs text-ink-muted">{kpi.subtitle}</p>
          ) : null}
          <p className="mt-2 text-xs font-medium text-accent">
            See records
          </p>
        </button>
      ))}
    </div>
  );
}
