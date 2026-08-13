"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { Issue } from "@/types/issue";
import type { AnalyticsDrill } from "@/types/analytics";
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
  fetchAnalyticsQuery,
  fetchJordanMetrics,
} from "@/lib/analytics/analytics-client";
import { describeIssueQueryFilters, uniqueFilterSummaryLines } from "@/lib/analytics/analytics-filters";
import type { JordanMetrics } from "@/lib/analytics/jordan-metrics";
import { IssueFilters } from "@/components/IssueFilters";
import { AnalyticsTrustBadge } from "@/components/analytics/AnalyticsTrustBadge";
import { InvestigationMetricCards } from "@/components/analytics/InvestigationMetricCards";
import {
  MonthlyTrendBars,
  RankedEntityTable,
} from "@/components/analytics/InvestigationPanels";
import { AnalyticsIssuesResultTable } from "@/components/analytics/AnalyticsIssuesResultTable";
import { AnalyticsPrintExportBar } from "@/components/analytics/AnalyticsPrintExportBar";
import { IssueViewDrawer } from "@/components/issues/IssueViewDrawer";
import { IssuePagination } from "@/components/IssuePagination";
import { dashboardPanel } from "@/components/issues/dashboard-ui";
import { copyMaintenanceRecordToClipboard } from "@/lib/issues/export-csv";
import { Toasts } from "@/components/Toasts";
import { useToasts } from "@/hooks/useToasts";

const PAGE_SIZE = 25;
const FILTER_DEBOUNCE_MS = 300;

const EMPTY_DRILL: AnalyticsDrill = {
  title: "Jordan-reported Issues",
  breadcrumb: ["Analytics", "Jordan"],
  filters: { jordanReported: true },
};

const EMPTY: JordanMetrics = {
  generatedAt: "",
  scannedIssues: 0,
  truncated: false,
  baseFilters: {},
  empty: true,
  summary: {
    scopedTotal: 0,
    jordanReports: 0,
    jordanReportingRate: 0,
    withNote: 0,
    withNamedHandler: 0,
    chronicJordan: 0,
  },
  kpis: [],
  categories: [],
  topVehicles: [],
  topImeis: [],
  monthlyTrend: [],
  trendInsufficient: true,
  drills: { allJordan: EMPTY_DRILL },
  trustNotes: [],
};

function JordanPageInner() {
  const { getAccessToken, isAdmin } = useAuth();
  const router = useRouter();

  const [filters, setFilters] = useState<IssuesFilterState>(defaultFilterState());
  const debouncedFilters = useDebouncedValue(filters, FILTER_DEBOUNCE_MS);
  const appliedFilters = useMemo(
    () => toIssueQueryFilters(debouncedFilters),
    [debouncedFilters],
  );

  const [metrics, setMetrics] = useState<JordanMetrics>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeDrill, setActiveDrill] = useState<AnalyticsDrill>(EMPTY_DRILL);
  const [issuePage, setIssuePage] = useState(1);
  const [issueItems, setIssueItems] = useState<Issue[]>([]);
  const [issueTotal, setIssueTotal] = useState(0);
  const [issuesLoading, setIssuesLoading] = useState(false);
  const [viewIssue, setViewIssue] = useState<Issue | null>(null);
  const { toasts, pushToast } = useToasts();

  const filtersKey = useMemo(() => JSON.stringify(appliedFilters), [appliedFilters]);
  const drillKey = useMemo(() => JSON.stringify(activeDrill), [activeDrill]);

  const filterSummary = useMemo(() => {
    const ui = describeFilterState(debouncedFilters);
    const query = describeIssueQueryFilters(appliedFilters);
    return ui.length > 0 ? ui : query;
  }, [debouncedFilters, appliedFilters]);

  const summaryLines = useMemo(() => {
    const s = metrics.summary;
    return [
      `Scoped Issues: ${s.scopedTotal}`,
      `Jordan Reports: ${s.jordanReports}`,
      `Jordan Reporting Rate: ${s.jordanReportingRate}%`,
      `Reports With Note: ${s.withNote}`,
      `Reports With Named Handler: ${s.withNamedHandler}`,
      `Chronic Jordan Issues: ${s.chronicJordan}`,
      `Active result: ${activeDrill.title}`,
      `Result rows: ${issueTotal}`,
    ];
  }, [metrics.summary, activeDrill.title, issueTotal]);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    /* eslint-disable react-hooks/set-state-in-effect -- loading when filters change */
    setLoading(true);
    setError(null);
    setIssuePage(1);
    setIssueItems([]);
    setIssueTotal(0);
    /* eslint-enable react-hooks/set-state-in-effect */
    void (async () => {
      try {
        const result = await fetchJordanMetrics(getAccessToken, appliedFilters);
        if (!cancelled) {
          setMetrics(result);
          setActiveDrill(result.drills.allJordan);
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to load Jordan metrics");
          setMetrics(EMPTY);
          setActiveDrill(EMPTY_DRILL);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [filtersKey, appliedFilters, getAccessToken, isAdmin]);

  useEffect(() => {
    if (!isAdmin || loading) return;
    let cancelled = false;
    /* eslint-disable react-hooks/set-state-in-effect -- loading issue list for active drill */
    setIssuesLoading(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    void (async () => {
      try {
        const result = await fetchAnalyticsQuery(getAccessToken, activeDrill, issuePage, PAGE_SIZE);
        if (!cancelled && result.view === "issues") {
          setIssueItems(result.items);
          setIssueTotal(result.total);
        }
      } catch {
        if (!cancelled) {
          setIssueItems([]);
          setIssueTotal(0);
        }
      } finally {
        if (!cancelled) setIssuesLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isAdmin, loading, drillKey, activeDrill, issuePage, getAccessToken]);

  const openDrill = useCallback((drill: AnalyticsDrill) => {
    setActiveDrill(drill);
    setIssuePage(1);
    const el = document.getElementById("jordan-results");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const openFullWorkspace = useCallback(
    (drill: AnalyticsDrill) => {
      router.push(analyticsResultsHref(drill));
    },
    [router],
  );

  function resetFilters() {
    setFilters(defaultFilterState());
    setIssuePage(1);
  }

  const metricCards = useMemo(
    () =>
      metrics.kpis.map((kpi) => ({
        id: kpi.id,
        label: kpi.label,
        value: kpi.format === "percent" ? `${kpi.value}%` : kpi.value,
        subtitle: kpi.subtitle,
        trust: kpi.trust,
        trustNote: kpi.trustNote,
        drill: kpi.drill,
      })),
    [metrics.kpis],
  );

  const activeDrillSummary = useMemo(() => {
    const lines = describeIssueQueryFilters(activeDrill.filters);
    if (activeDrill.requireNonEmpty) lines.unshift(`Category field: ${activeDrill.requireNonEmpty}`);
    if (activeDrill.requireJordanHasNote) lines.push("Jordan: has report note");
    if (activeDrill.requireJordanNamedHandler) lines.push("Jordan: has named handler");
    if (activeDrill.repeatCountMin != null) {
      lines.push(`Repeat count: ≥ ${activeDrill.repeatCountMin}`);
    }
    return lines;
  }, [activeDrill]);

  return (
    <div className="space-y-6">
      <section className={`${dashboardPanel} space-y-3 p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              Jordan Analytics
            </h2>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              Escalation volume, failure categories, concentration, and underlying issue records —
              using the same filter engine as Issues.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <AnalyticsPrintExportBar
              drill={activeDrill}
              filterSummary={uniqueFilterSummaryLines([...filterSummary, ...activeDrillSummary])}
              summaryLines={summaryLines}
              printTitle="MNVR Analytics — Jordan"
              getAccessToken={getAccessToken}
              onError={(msg) => pushToast("error", msg)}
              onSuccess={(msg) => pushToast("success", msg)}
            />
            <button
              type="button"
              className="analytics-no-print rounded-lg border border-zinc-200 px-3 py-2 text-sm dark:border-zinc-700"
              onClick={resetFilters}
            >
              Reset
            </button>
          </div>
        </div>
        <div className="analytics-no-print">
          <IssueFilters value={filters} onChange={setFilters} />
        </div>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Filters apply live (same engine as Issues). Every KPI, category, vehicle, IMEI, and month
          uses this filtered dataset — including This Month / custom date ranges.
          {metrics.truncated
            ? ` Scan capped at ${metrics.scannedIssues.toLocaleString()} rows.`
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

      <InvestigationMetricCards metrics={metricCards} loading={loading} onSelect={openDrill} />

      <section className={`${dashboardPanel} p-4`}>
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          Failure categories
        </h3>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          Non-exclusive counts among Jordan reports. Click a category to load Jordan + category
          issues.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {metrics.categories.map((row) => (
            <button
              key={row.field}
              type="button"
              disabled={loading}
              onClick={() => openDrill(row.drill)}
              className="rounded-xl border border-zinc-200 bg-white p-4 text-left transition hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:bg-zinc-900"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  {row.shortLabel}
                </span>
                <AnalyticsTrustBadge trust="caveat" note={row.drill.trustNote} />
              </div>
              <div className="mt-2 text-3xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
                {loading ? "…" : row.count.toLocaleString()}
              </div>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                {row.percentOfJordan}% of Jordan reports
              </p>
              <p className="mt-3 text-xs font-medium text-blue-700 dark:text-blue-300">
                View underlying records →
              </p>
            </button>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <RankedEntityTable
          title="Top vehicles"
          description="Vehicles with the most Jordan reports in the current filter scope."
          rows={metrics.topVehicles}
          onSelect={openDrill}
        />
        <RankedEntityTable
          title="Top IMEIs"
          description="IMEIs with the most Jordan reports in the current filter scope."
          rows={metrics.topImeis}
          onSelect={openDrill}
        />
      </div>

      <MonthlyTrendBars
        points={metrics.monthlyTrend}
        insufficient={metrics.trendInsufficient}
        onSelect={openDrill}
      />

      {metrics.trustNotes.length > 0 ? (
        <section className={`${dashboardPanel} space-y-2 p-4`}>
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Data notes</h3>
          <ul className="list-disc space-y-1 pl-5 text-xs text-zinc-600 dark:text-zinc-300">
            {metrics.trustNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <section id="jordan-results" className={`${dashboardPanel} space-y-3 p-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {activeDrill.breadcrumb.join(" → ")}
            </p>
            <h3 className="mt-1 text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              {activeDrill.title}
            </h3>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {issueTotal.toLocaleString()} underlying issue
              {issueTotal === 1 ? "" : "s"}
              {activeDrill.trustNote ? ` · ${activeDrill.trustNote}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => openFullWorkspace(activeDrill)}
            className="analytics-no-print text-sm font-medium text-blue-700 dark:text-blue-300"
          >
            Open full result workspace →
          </button>
        </div>
        <AnalyticsIssuesResultTable
          items={issueItems}
          loading={issuesLoading || loading}
          page={issuePage}
          pageSize={PAGE_SIZE}
          onView={setViewIssue}
        />
        <div className="analytics-no-print">
          <IssuePagination
            page={issuePage}
            pageSize={PAGE_SIZE}
            total={issueTotal}
            onPageChange={setIssuePage}
            onPageSizeChange={() => undefined}
            hidePageSize
          />
        </div>
      </section>

      <IssueViewDrawer
        open={!!viewIssue}
        issue={viewIssue}
        onClose={() => setViewIssue(null)}
        onCopy={async (issue) => {
          try {
            await copyMaintenanceRecordToClipboard(issue);
            pushToast("success", "Copied maintenance record");
          } catch (e) {
            pushToast("error", e instanceof Error ? e.message : "Copy failed");
          }
        }}
      />
      <Toasts toasts={toasts} />
    </div>
  );
}

export default function JordanAnalyticsPage() {
  return (
    <Suspense
      fallback={<div className={`${dashboardPanel} p-6 text-sm text-zinc-500`}>Loading…</div>}
    >
      <JordanPageInner />
    </Suspense>
  );
}
