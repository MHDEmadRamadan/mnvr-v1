"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { AnalyticsKpiCard, CommandCenterMetrics, FailureCategoryBreakdown } from "@/types/analytics";
import { toUserMessage } from "@/lib/user-error";
import { useAuth } from "@/contexts/AuthContext";
import {
  defaultFilterState,
  toIssueQueryFilters,
  type IssuesFilterState,
} from "@/lib/issue-filters";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  analyticsResultsHref,
  fetchCommandCenterMetrics,
} from "@/lib/analytics/analytics-client";
import { AnalyticsBody } from "@/components/analytics/AnalyticsBody";
import { AnalyticsFilterPanel } from "@/components/analytics/AnalyticsFilterPanel";
import { AnalyticsKpiGrid } from "@/components/analytics/AnalyticsKpiGrid";
import { FailureCategoryBreakdownPanel } from "@/components/analytics/FailureCategoryBreakdown";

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
  const [attempt, setAttempt] = useState(0);
  const ready = metrics.generatedAt !== "";

  const filtersKey = useMemo(() => JSON.stringify(appliedFilters), [appliedFilters]);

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
          setError(toUserMessage(e, "Try again in a moment."));
          setMetrics(EMPTY);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [filtersKey, appliedFilters, getAccessToken, isAdmin, attempt]);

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
      <AnalyticsFilterPanel
        title="Overview"
        description="The main numbers for the records you select. Open any number to see the records behind it."
        filters={filters}
        onChange={setFilters}
        scannedIssues={metrics.scannedIssues}
        truncated={metrics.truncated}
        error={error}
        ready={ready}
        onRetry={() => setAttempt((n) => n + 1)}
      />

      <AnalyticsBody ready={ready} failed={!!error}>

      <AnalyticsKpiGrid kpis={metrics.kpis} loading={loading} onSelect={onKpi} />

      <FailureCategoryBreakdownPanel
        categories={metrics.failureCategories}
        loading={loading}
        onSelect={onCategory}
      />
      </AnalyticsBody>
    </div>
  );
}
