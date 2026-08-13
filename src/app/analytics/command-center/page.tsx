"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { AnalyticsKpiCard, CommandCenterMetrics, FailureCategoryBreakdown } from "@/types/analytics";
import { useAuth } from "@/contexts/AuthContext";
import {
  defaultFilterState,
  describeFilterState,
  toIssueQueryFilters,
  type IssuesFilterState,
} from "@/lib/issue-filters";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  analyticsResultsHref,
  fetchCommandCenterMetrics,
} from "@/lib/analytics/analytics-client";
import { describeIssueQueryFilters } from "@/lib/analytics/analytics-filters";
import { IssueFilters } from "@/components/IssueFilters";
import { AnalyticsKpiGrid } from "@/components/analytics/AnalyticsKpiGrid";
import { FailureCategoryBreakdownPanel } from "@/components/analytics/FailureCategoryBreakdown";
import { dashboardPanel } from "@/components/issues/dashboard-ui";

const FILTER_DEBOUNCE_MS = 300;

const EMPTY: CommandCenterMetrics = {
  generatedAt: "",
  scannedIssues: 0,
  truncated: false,
  baseFilters: {},
  kpis: [],
  failureCategories: [],
  topFailureLabel: null,
  topFailureCount: 0,
};

export default function CommandCenterPage() {
  const { getAccessToken, isAdmin } = useAuth();
  const router = useRouter();
  const [filters, setFilters] = useState<IssuesFilterState>(defaultFilterState());
  const debouncedFilters = useDebouncedValue(filters, FILTER_DEBOUNCE_MS);
  const appliedFilters = useMemo(
    () => toIssueQueryFilters(debouncedFilters),
    [debouncedFilters],
  );
  const [metrics, setMetrics] = useState<CommandCenterMetrics>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const filtersKey = useMemo(() => JSON.stringify(appliedFilters), [appliedFilters]);

  const filterSummary = useMemo(() => {
    const ui = describeFilterState(debouncedFilters);
    return ui.length > 0 ? ui : describeIssueQueryFilters(appliedFilters);
  }, [debouncedFilters, appliedFilters]);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    /* eslint-disable react-hooks/set-state-in-effect -- loading flag when analytics filters change */
    setLoading(true);
    setError(null);
    /* eslint-enable react-hooks/set-state-in-effect */
    void (async () => {
      try {
        const result = await fetchCommandCenterMetrics(getAccessToken, appliedFilters);
        if (!cancelled) setMetrics(result);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to load metrics");
          setMetrics(EMPTY);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [filtersKey, appliedFilters, getAccessToken, isAdmin]);

  const openDrill = useCallback(
    (drill: AnalyticsKpiCard["drill"]) => {
      router.push(analyticsResultsHref(drill));
    },
    [router],
  );

  const onKpi = useCallback(
    (kpi: AnalyticsKpiCard) => {
      openDrill(kpi.drill);
    },
    [openDrill],
  );

  const onCategory = useCallback(
    (row: FailureCategoryBreakdown) => {
      openDrill(row.drill);
    },
    [openDrill],
  );

  return (
    <div className="space-y-6">
      <section className={`${dashboardPanel} space-y-3 p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Command Center</h2>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              Executive KPIs over the same Issues filter engine as Investigation, Reliability, and
              Jordan.
            </p>
          </div>
          <button
            type="button"
            className="analytics-no-print rounded-lg border border-zinc-200 px-3 py-2 text-sm dark:border-zinc-700"
            onClick={() => setFilters(defaultFilterState())}
          >
            Reset
          </button>
        </div>
        <div className="analytics-no-print">
          <IssueFilters value={filters} onChange={setFilters} />
        </div>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Filters apply live. Soft-deleted issues are excluded. Every KPI uses this filtered dataset —
          including This Month / custom date ranges.
          {metrics.truncated
            ? ` Result set truncated at scan cap (${metrics.scannedIssues.toLocaleString()} rows).`
            : null}
        </p>
        {filterSummary.length > 0 ? (
          <p className="text-xs text-zinc-600 dark:text-zinc-300">
            Active scope: {filterSummary.join(" · ")}
          </p>
        ) : null}
      </section>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      ) : null}

      <AnalyticsKpiGrid kpis={metrics.kpis} loading={loading} onSelect={onKpi} />

      <FailureCategoryBreakdownPanel
        categories={metrics.failureCategories}
        loading={loading}
        onSelect={onCategory}
      />
    </div>
  );
}
