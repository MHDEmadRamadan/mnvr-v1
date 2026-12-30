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
          className={`${dashboardPanel} flex flex-col p-4 text-left transition hover:bg-subtle disabled:opacity-60`}
        >
          <div className="flex w-full items-start justify-between gap-2">
            <span className="text-xs font-medium text-ink-muted">
              {m.label}
            </span>
            <AnalyticsTrustBadge trust={m.trust} note={m.trustNote} />
          </div>
          <div className="mt-2 text-2xl font-semibold tabular-nums text-ink">
            {typeof m.value === "number" ? m.value.toLocaleString() : m.value}
          </div>
          {m.subtitle ? (
            <p className="mt-1 text-xs text-ink-muted">{m.subtitle}</p>
          ) : null}
          <p className="mt-2 text-xs font-medium text-accent">
            See records
          </p>
        </button>
      ))}
    </div>
  );
}
