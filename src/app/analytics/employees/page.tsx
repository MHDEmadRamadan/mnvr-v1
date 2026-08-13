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
  fetchEmployeeMetrics,
} from "@/lib/analytics/analytics-client";
import { describeIssueQueryFilters } from "@/lib/analytics/analytics-filters";
import type { EmployeeMetrics } from "@/lib/analytics/employee-metrics";
import { UNASSIGNED_EMPLOYEE_LABEL } from "@/lib/analytics/employee-metrics";
import { IssueFilters } from "@/components/IssueFilters";
import { InvestigationMetricCards } from "@/components/analytics/InvestigationMetricCards";
import { EmployeeRankingTable } from "@/components/analytics/InvestigationPanels";
import { AnalyticsIssuesResultTable } from "@/components/analytics/AnalyticsIssuesResultTable";
import { AnalyticsPrintExportBar } from "@/components/analytics/AnalyticsPrintExportBar";
import { IssueViewDrawer } from "@/components/issues/IssueViewDrawer";
import { IssuePagination } from "@/components/IssuePagination";
import { dashboardPanel, dashboardSelect } from "@/components/issues/dashboard-ui";
import { copyMaintenanceRecordToClipboard } from "@/lib/issues/export-csv";
import { Toasts } from "@/components/Toasts";
import { useToasts } from "@/hooks/useToasts";

const PAGE_SIZE = 25;
const FILTER_DEBOUNCE_MS = 300;

const EMPTY_DRILL: AnalyticsDrill = {
  title: "All issues",
  breadcrumb: ["Analytics", "Employees"],
  filters: {},
};

const EMPTY: EmployeeMetrics = {
  generatedAt: "",
  scannedIssues: 0,
  truncated: false,
  baseFilters: {},
  empty: true,
  monthLabels: { thisMonth: "", previousMonth: "" },
  summary: { totalIssues: 0, thisMonth: 0, previousMonth: 0, employeeCount: 0 },
  topResolver: null,
  topResolverThisMonth: null,
  ranking: [],
  kpis: [],
  drills: {
    allIssues: EMPTY_DRILL,
    thisMonth: EMPTY_DRILL,
    previousMonth: EMPTY_DRILL,
  },
  trustNotes: [],
};

function EmployeesPageInner() {
  const { getAccessToken, isAdmin } = useAuth();
  const router = useRouter();

  const [filters, setFilters] = useState<IssuesFilterState>(defaultFilterState());
  const [selectedEmployeeId, setSelectedEmployeeId] = useState("");
  const debouncedFilters = useDebouncedValue(filters, FILTER_DEBOUNCE_MS);
  const appliedFilters = useMemo(() => {
    const query = toIssueQueryFilters(debouncedFilters);
    if (selectedEmployeeId) query.createdById = selectedEmployeeId;
    return query;
  }, [debouncedFilters, selectedEmployeeId]);

  const [metrics, setMetrics] = useState<EmployeeMetrics>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [employeeOptions, setEmployeeOptions] = useState<{ id: string; name: string }[]>([]);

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
    const top = metrics.topResolver;
    const topMonth = metrics.topResolverThisMonth;
    return [
      `Total Issues: ${s.totalIssues}`,
      `Issues This Month (${metrics.monthLabels.thisMonth}): ${s.thisMonth}`,
      `Previous Month (${metrics.monthLabels.previousMonth}): ${s.previousMonth}`,
      `Employees: ${s.employeeCount}`,
      top
        ? `Top Resolver: ${top.name} (${top.allTime} all-time, ${top.thisMonth} this month)`
        : "Top Resolver: —",
      topMonth
        ? `Top Resolver This Month: ${topMonth.name} (${topMonth.thisMonth})`
        : "Top Resolver This Month: —",
      `Active result: ${activeDrill.title}`,
      `Result rows: ${issueTotal}`,
      ...metrics.ranking.map(
        (row) =>
          `#${row.rank} ${row.name}: all-time ${row.allTime}, this month ${row.thisMonth}, prev ${row.previousMonth}, MoM ${row.momChange == null ? "n/a" : `${row.momChange}%`}, ${row.percentOfTotal}% of total`,
      ),
    ];
  }, [metrics, activeDrill.title, issueTotal]);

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
        const result = await fetchEmployeeMetrics(getAccessToken, appliedFilters);
        if (!cancelled) {
          setMetrics(result);
          setActiveDrill(result.drills.allIssues);
          setEmployeeOptions((prev) => {
            const next = new Map(prev.map((row) => [row.id, row]));
            if (!appliedFilters.createdBy && !appliedFilters.createdById) next.clear();
            for (const row of result.ranking) next.set(row.id, { id: row.id, name: row.name });
            return [...next.values()].sort((a, b) => a.name.localeCompare(b.name));
          });
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to load employee metrics");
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
    const el = document.getElementById("employee-results");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const openFullWorkspace = useCallback(
    (drill: AnalyticsDrill) => {
      router.push(analyticsResultsHref(drill));
    },
    [router],
  );

  function resetFilters() {
    setSelectedEmployeeId("");
    setFilters(defaultFilterState());
    setIssuePage(1);
  }

  function onFiltersChange(next: IssuesFilterState) {
    if (next.createdBy.trim() !== filters.createdBy.trim()) {
      const selected = employeeOptions.find((row) => row.id === selectedEmployeeId);
      if (!selected || selected.name !== next.createdBy.trim()) {
        setSelectedEmployeeId("");
      }
    }
    setFilters(next);
  }

  function selectEmployee(id: string) {
    setSelectedEmployeeId(id);
    const name = employeeOptions.find((row) => row.id === id)?.name ?? "";
    setFilters((prev) => ({
      ...prev,
      createdBy: name && name !== UNASSIGNED_EMPLOYEE_LABEL ? name : "",
    }));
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

  const selectedEmployeeValue = selectedEmployeeId;

  return (
    <div className="space-y-6">
      <section className={`${dashboardPanel} space-y-3 p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              Employee Resolution
            </h2>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              Issues resolved per employee. Ownership is{" "}
              <code className="rounded bg-zinc-100 px-1 dark:bg-zinc-800">created_by</code> — the
              employee who creates the issue is the employee who resolves it.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <AnalyticsPrintExportBar
              drill={activeDrill}
              filterSummary={filterSummary}
              summaryLines={summaryLines}
              printTitle="MNVR Analytics — Employee Resolution"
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
        <div className="analytics-no-print flex flex-wrap items-end gap-3">
          <label className="block min-w-[16rem] text-xs font-medium text-zinc-600 dark:text-zinc-300">
            Employee
            <select
              className={`${dashboardSelect} mt-1`}
              value={selectedEmployeeValue}
              onChange={(e) => selectEmployee(e.target.value)}
              disabled={loading}
            >
              <option value="">All Employees</option>
              {employeeOptions
                .filter((row) => row.name !== UNASSIGNED_EMPLOYEE_LABEL)
                .map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <div className="analytics-no-print">
          <IssueFilters value={filters} onChange={onFiltersChange} />
        </div>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Filters apply live (same engine as Issues). Every KPI, ranking row, and drill uses this
          filtered dataset — including This Month / custom date ranges.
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

      <EmployeeRankingTable
        rows={metrics.ranking}
        monthLabels={metrics.monthLabels}
        loading={loading}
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

      <section id="employee-results" className={`${dashboardPanel} space-y-3 p-4`}>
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

export default function EmployeesAnalyticsPage() {
  return (
    <Suspense
      fallback={<div className={`${dashboardPanel} p-6 text-sm text-zinc-500`}>Loading…</div>}
    >
      <EmployeesPageInner />
    </Suspense>
  );
}
