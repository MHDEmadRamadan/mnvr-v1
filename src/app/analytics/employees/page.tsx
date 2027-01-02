"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { Issue } from "@/types/issue";
import type { AnalyticsDrill } from "@/types/analytics";
import { toUserMessage } from "@/lib/user-error";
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
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { AnalyticsBody } from "@/components/analytics/AnalyticsBody";
import { AnalyticsFilterPanel } from "@/components/analytics/AnalyticsFilterPanel";
import { InvestigationMetricCards } from "@/components/analytics/InvestigationMetricCards";
import { EmployeeRankingTable } from "@/components/analytics/InvestigationPanels";
import { AnalyticsIssuesResultTable } from "@/components/analytics/AnalyticsIssuesResultTable";
import { AnalyticsPrintExportBar } from "@/components/analytics/AnalyticsPrintExportBar";
import { IssueViewDrawer } from "@/components/issues/IssueViewDrawer";
import { IssuePagination } from "@/components/IssuePagination";
import { dashboardPanel, dashboardSelect } from "@/components/issues/dashboard-ui";
import { copyMaintenanceRecordToClipboard } from "@/lib/issues/export-csv";
import { Toasts } from "@/components/Toasts";
import { useViewedIssue } from "@/hooks/useViewedIssue";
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
  const [attempt, setAttempt] = useState(0);
  const ready = metrics.generatedAt !== "";
  const [employeeOptions, setEmployeeOptions] = useState<{ id: string; name: string }[]>([]);

  const [activeDrill, setActiveDrill] = useState<AnalyticsDrill>(EMPTY_DRILL);
  const [issuePage, setIssuePage] = useState(1);
  const [issueItems, setIssueItems] = useState<Issue[]>([]);
  const [issueTotal, setIssueTotal] = useState(0);
  const [issuesLoading, setIssuesLoading] = useState(false);
  const [issuesError, setIssuesError] = useState<string | null>(null);
  const [issuesAttempt, setIssuesAttempt] = useState(0);
  const { toasts, pushToast, dismissToast } = useToasts();
  const { viewIssue, setViewIssue, onLifecycleChange } = useViewedIssue(pushToast);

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
      `Total issues: ${s.totalIssues}`,
      `Issues this month (${metrics.monthLabels.thisMonth}): ${s.thisMonth}`,
      `Previous Month (${metrics.monthLabels.previousMonth}): ${s.previousMonth}`,
      `Employees: ${s.employeeCount}`,
      top
        ? `Most records created: ${top.name} (${top.allTime} all-time, ${top.thisMonth} this month)`
        : "Most records created: —",
      topMonth
        ? `Most records this month: ${topMonth.name} (${topMonth.thisMonth})`
        : "Most records this month: —",
      `Active result: ${activeDrill.title}`,
      `Result rows: ${issueTotal}`,
      ...metrics.ranking.map(
        (row) =>
          `#${row.rank} ${row.name}: all-time ${row.allTime}, this month ${row.thisMonth}, prev ${row.previousMonth}, change ${row.momChange == null ? "n/a" : `${row.momChange}%`}, ${row.percentOfTotal}% of total`,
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
          setError(toUserMessage(e, "Try again in a moment."));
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
  }, [filtersKey, appliedFilters, getAccessToken, isAdmin, attempt]);

  useEffect(() => {
    if (!isAdmin || loading || !ready) return;
    let cancelled = false;
    /* eslint-disable react-hooks/set-state-in-effect -- loading issue list for active drill */
    setIssuesLoading(true);
    setIssuesError(null);
    /* eslint-enable react-hooks/set-state-in-effect */
    void (async () => {
      try {
        const result = await fetchAnalyticsQuery(getAccessToken, activeDrill, issuePage, PAGE_SIZE);
        if (!cancelled && result.view === "issues") {
          setIssueItems(result.items);
          setIssueTotal(result.total);
        }
      } catch (e) {
        if (!cancelled) {
          setIssuesError(toUserMessage(e, "Try again in a moment."));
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
  }, [isAdmin, loading, ready, issuesAttempt, drillKey, activeDrill, issuePage, getAccessToken]);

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
      <AnalyticsFilterPanel
        title="Work by employee"
        description="Issues counted for the person who created the record."
        filters={filters}
        onChange={onFiltersChange}
        actions={
          <AnalyticsPrintExportBar
              drill={activeDrill}
              filterSummary={filterSummary}
              summaryLines={summaryLines}
              printTitle="MNVR Analytics — Employee Resolution"
              getAccessToken={getAccessToken}
              onError={(msg) => pushToast("error", msg)}
              onSuccess={(msg) => pushToast("success", msg)}
            />
        }
        scannedIssues={metrics.scannedIssues}
        truncated={metrics.truncated}
        error={error}
        ready={ready}
        onRetry={() => setAttempt((n) => n + 1)}
      >
        <label className="block max-w-xs text-xs font-medium text-ink-soft">
            Employee
            <select
              className={`${dashboardSelect} mt-1`}
              value={selectedEmployeeValue}
              onChange={(e) => selectEmployee(e.target.value)}
              disabled={loading}
            >
              <option value="">All employees</option>
              {employeeOptions
                .filter((row) => row.name !== UNASSIGNED_EMPLOYEE_LABEL)
                .map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
            </select>
          </label>
      </AnalyticsFilterPanel>

      <AnalyticsBody ready={ready} failed={!!error}>

      <InvestigationMetricCards metrics={metricCards} loading={loading} onSelect={openDrill} />

      <EmployeeRankingTable
        rows={metrics.ranking}
        monthLabels={metrics.monthLabels}
        loading={loading}
        onSelect={openDrill}
      />

      {metrics.trustNotes.length > 0 ? (
        <section className={`${dashboardPanel} space-y-2 p-4`}>
          <h3 className="text-sm font-semibold text-ink">Data notes</h3>
          <ul className="list-disc space-y-1 pl-5 text-xs text-ink-soft">
            {metrics.trustNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <section id="employee-results" className={`${dashboardPanel} space-y-3 p-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs text-ink-muted">
              {activeDrill.breadcrumb.join(" → ")}
            </p>
            <h3 className="mt-1 text-lg font-semibold text-ink">
              {activeDrill.title}
            </h3>
            <p className="mt-1 text-xs text-ink-muted">
              {issueTotal.toLocaleString()} issue
              {issueTotal === 1 ? "" : "s"}
              {activeDrill.trustNote ? ` · ${activeDrill.trustNote}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => openFullWorkspace(activeDrill)}
            className="analytics-no-print text-sm font-medium text-accent"
          >
            Open as a full page
          </button>
        </div>
        {issuesError ? (
          <Alert
            title="The records could not be loaded"
            action={
              <Button variant="secondary" size="sm" onClick={() => setIssuesAttempt((n) => n + 1)}>
                Try again
              </Button>
            }
          >
            {issuesError}
          </Alert>
        ) : (
          <AnalyticsIssuesResultTable
            items={issueItems}
            loading={issuesLoading || loading}
            page={issuePage}
            pageSize={PAGE_SIZE}
            onView={setViewIssue}
          />
        )}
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
      </AnalyticsBody>

      <IssueViewDrawer
        open={!!viewIssue}
        issue={viewIssue}
        onChanged={onLifecycleChange}
        onClose={() => setViewIssue(null)}
        onCopy={async (issue) => {
          try {
            await copyMaintenanceRecordToClipboard(issue);
            pushToast("success", "Copied maintenance record");
          } catch (e) {
            pushToast("error", toUserMessage(e, "Copy failed"));
          }
        }}
      />
      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default function EmployeesAnalyticsPage() {
  return (
    <Suspense
      fallback={<div className={`${dashboardPanel} p-6 text-sm text-ink-muted`}>Loading…</div>}
    >
      <EmployeesPageInner />
    </Suspense>
  );
}
