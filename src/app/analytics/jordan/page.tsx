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
  fetchJordanMetrics,
} from "@/lib/analytics/analytics-client";
import { describeIssueQueryFilters, uniqueFilterSummaryLines } from "@/lib/analytics/analytics-filters";
import type { JordanMetrics } from "@/lib/analytics/jordan-metrics";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { AnalyticsBody } from "@/components/analytics/AnalyticsBody";
import { AnalyticsFilterPanel } from "@/components/analytics/AnalyticsFilterPanel";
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
import { useViewedIssue } from "@/hooks/useViewedIssue";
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
  const [attempt, setAttempt] = useState(0);
  const ready = metrics.generatedAt !== "";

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
    return [
      `Selected issues: ${s.scopedTotal}`,
      `Jordan reports: ${s.jordanReports}`,
      `Jordan reporting rate: ${s.jordanReportingRate}%`,
      `Reports with note: ${s.withNote}`,
      `Reports with named handler: ${s.withNamedHandler}`,
      `Chronic Jordan issues: ${s.chronicJordan}`,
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
    const el = document.getElementById("jordan-results");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const openFullWorkspace = useCallback(
    (drill: AnalyticsDrill) => {
      router.push(analyticsResultsHref(drill));
    },
    [router],
  );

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
      <AnalyticsFilterPanel
        title="Jordan reports"
        description="Issues reported to the Jordan team: how many, for what, and which vehicles and devices."
        filters={filters}
        onChange={setFilters}
        actions={
          <AnalyticsPrintExportBar
              drill={activeDrill}
              filterSummary={uniqueFilterSummaryLines([...filterSummary, ...activeDrillSummary])}
              summaryLines={summaryLines}
              printTitle="MNVR Analytics — Jordan"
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
      />

      <AnalyticsBody ready={ready} failed={!!error}>

      <InvestigationMetricCards metrics={metricCards} loading={loading} onSelect={openDrill} />

      <section className={`${dashboardPanel} p-4`}>
        <h3 className="text-sm font-semibold text-ink">
          Failure categories
        </h3>
        <p className="mt-1 text-xs text-ink-muted">
          One report can count in more than one category. Choose a category to list its records below.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
          {metrics.categories.map((row) => (
            <button
              key={row.field}
              type="button"
              disabled={loading}
              onClick={() => openDrill(row.drill)}
              className="rounded-lg border border-line bg-surface p-3 text-left transition sm:p-4 hover:bg-subtle disabled:opacity-60"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-ink">
                  {row.shortLabel}
                </span>
                <AnalyticsTrustBadge trust="caveat" note={row.drill.trustNote} />
              </div>
              <div className="mt-2 text-2xl font-semibold tabular-nums text-ink">
                {loading ? "…" : row.count.toLocaleString()}
              </div>
              <p className="mt-1 text-xs text-ink-muted">
                {row.percentOfJordan}% of Jordan reports
              </p>
              <p className="mt-2 text-xs font-medium text-accent">
                See records
              </p>
            </button>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <RankedEntityTable
          title="Top vehicles"
          entityLabel="Vehicle"
          description="Vehicles with the most Jordan reports."
          rows={metrics.topVehicles}
          onSelect={openDrill}
        />
        <RankedEntityTable
          title="Top devices"
          entityLabel="IMEI"
          description="Devices with the most Jordan reports."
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
          <h3 className="text-sm font-semibold text-ink">Data notes</h3>
          <ul className="list-disc space-y-1 pl-5 text-xs text-ink-soft">
            {metrics.trustNotes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <section id="jordan-results" className={`${dashboardPanel} space-y-3 p-4`}>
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

export default function JordanAnalyticsPage() {
  return (
    <Suspense
      fallback={<div className={`${dashboardPanel} p-6 text-sm text-ink-muted`}>Loading…</div>}
    >
      <JordanPageInner />
    </Suspense>
  );
}
