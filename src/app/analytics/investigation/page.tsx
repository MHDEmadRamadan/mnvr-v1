"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import type { Issue } from "@/types/issue";
import type { AnalyticsDrill, FailureCategoryField } from "@/types/analytics";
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
  fetchInvestigationMetrics,
} from "@/lib/analytics/analytics-client";
import { describeIssueQueryFilters } from "@/lib/analytics/analytics-filters";
import type {
  CategoryInvestigation,
  InvestigationMetrics,
} from "@/lib/analytics/investigation-metrics";
import { FAILURE_CATEGORY_DEFS } from "@/lib/analytics/analytics-core";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { AnalyticsBody } from "@/components/analytics/AnalyticsBody";
import { AnalyticsFilterPanel } from "@/components/analytics/AnalyticsFilterPanel";
import { AnalyticsTrustBadge } from "@/components/analytics/AnalyticsTrustBadge";
import { InvestigationMetricCards } from "@/components/analytics/InvestigationMetricCards";
import {
  MonthlyTrendBars,
  PhraseParetoTable,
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

const EMPTY: InvestigationMetrics = {
  generatedAt: "",
  scannedIssues: 0,
  truncated: false,
  baseFilters: {},
  overview: FAILURE_CATEGORY_DEFS.map((def, idx) => ({
    field: def.field,
    shortLabel: def.shortLabel,
    label: def.label,
    count: 0,
    percent: 0,
    rank: idx + 1,
    trust: "trusted" as const,
    trustNote: "Non-empty component field count.",
    momChange: null,
    momLabel: "",
  })),
  categories: {
    pmmIssue: emptyCategory("pmmIssue"),
    motherboardIssue: emptyCategory("motherboardIssue"),
    ssdIssue: emptyCategory("ssdIssue"),
    otherIssue: emptyCategory("otherIssue"),
  },
};

function emptyCategory(field: FailureCategoryField): CategoryInvestigation {
  const def = FAILURE_CATEGORY_DEFS.find((d) => d.field === field)!;
  const noopDrill: AnalyticsDrill = {
    title: def.label,
    breadcrumb: ["Analytics", "Investigation", def.shortLabel],
    filters: {},
    requireNonEmpty: field,
  };
  return {
    field,
    shortLabel: def.shortLabel,
    label: def.label,
    totalIssues: 0,
    percentOfScoped: 0,
    vehiclesAffected: 0,
    imeisAffected: 0,
    jordanCount: 0,
    jordanRate: 0,
    replacementLinked: 0,
    replacementRate: 0,
    replacementNew: 0,
    replacementUsed: 0,
    chronicPairCount: 0,
    summaryText: "",
    trendInsufficient: true,
    momChange: null,
    momLabel: "",
    topVehicles: [],
    topImeis: [],
    phrases: [],
    monthlyTrend: [],
    concentration: {
      top5VehicleShare: 0,
      top10VehicleShare: 0,
      top5ImeiShare: 0,
      top10ImeiShare: 0,
    },
    drills: {
      allIssues: noopDrill,
      vehicles: noopDrill,
      imeis: noopDrill,
      jordan: noopDrill,
      replacements: noopDrill,
      replacementNew: noopDrill,
      replacementUsed: noopDrill,
      chronicPairs: noopDrill,
      top5Vehicles: noopDrill,
      top10Vehicles: noopDrill,
      top10Imeis: noopDrill,
    },
  };
}

function isFailureField(value: string | null): value is FailureCategoryField {
  return (
    value === "pmmIssue" ||
    value === "motherboardIssue" ||
    value === "ssdIssue" ||
    value === "otherIssue"
  );
}

function InvestigationPageInner() {
  const { getAccessToken, isAdmin } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const categoryParam = searchParams.get("category");

  // Live filters (same UX as Issues): draft → debounce → toIssueQueryFilters → metrics + table.
  const [filters, setFilters] = useState<IssuesFilterState>(defaultFilterState());
  const debouncedFilters = useDebouncedValue(filters, FILTER_DEBOUNCE_MS);
  const appliedFilters = useMemo(
    () => toIssueQueryFilters(debouncedFilters),
    [debouncedFilters],
  );
  const selectedField: FailureCategoryField = isFailureField(categoryParam)
    ? categoryParam
    : "ssdIssue";
  const [metrics, setMetrics] = useState<InvestigationMetrics>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const ready = metrics.generatedAt !== "";

  const [issuePage, setIssuePage] = useState(1);
  const [issueItems, setIssueItems] = useState<Issue[]>([]);
  const [issueTotal, setIssueTotal] = useState(0);
  const [issuesLoading, setIssuesLoading] = useState(false);
  const [issuesError, setIssuesError] = useState<string | null>(null);
  const [issuesAttempt, setIssuesAttempt] = useState(0);
  const { toasts, pushToast, dismissToast } = useToasts();
  const { viewIssue, setViewIssue, onLifecycleChange } = useViewedIssue(pushToast);

  const filtersKey = useMemo(() => JSON.stringify(appliedFilters), [appliedFilters]);
  const category = metrics.categories[selectedField];

  const filterSummary = useMemo(() => {
    const ui = describeFilterState(debouncedFilters);
    const query = describeIssueQueryFilters(appliedFilters);
    const categoryLine = `Category: ${category?.shortLabel ?? selectedField}`;
    return ui.length > 0 ? [categoryLine, ...ui] : [categoryLine, ...query];
  }, [debouncedFilters, appliedFilters, category?.shortLabel, selectedField]);

  const summaryLines = useMemo(() => {
    if (!category) return [];
    return [
      `Total issues: ${category.totalIssues}`,
      `Vehicles: ${category.vehiclesAffected}`,
      `IMEIs: ${category.imeisAffected}`,
      `Jordan: ${category.jordanCount}`,
      `Replacement: ${category.replacementLinked}`,
      `Chronic pairs: ${category.chronicPairCount}`,
      `New parts: ${category.replacementNew}`,
      `Used parts: ${category.replacementUsed}`,
    ];
  }, [category]);

  const selectCategory = useCallback(
    (field: FailureCategoryField) => {
      setIssuePage(1);
      const params = new URLSearchParams(searchParams.toString());
      params.set("category", field);
      router.replace(`/analytics/investigation?${params.toString()}`);
    },
    [router, searchParams],
  );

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
        const result = await fetchInvestigationMetrics(getAccessToken, appliedFilters);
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

  useEffect(() => {
    if (!isAdmin || loading || !ready) return;
    const drill = metrics.categories[selectedField]?.drills.allIssues;
    if (!drill) return;
    let cancelled = false;
    /* eslint-disable react-hooks/set-state-in-effect -- loading category issue list */
    setIssuesLoading(true);
    setIssuesError(null);
    /* eslint-enable react-hooks/set-state-in-effect */
    void (async () => {
      try {
        const result = await fetchAnalyticsQuery(getAccessToken, drill, issuePage, PAGE_SIZE);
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
  }, [isAdmin, loading, ready, issuesAttempt, selectedField, issuePage, metrics.categories, getAccessToken]);

  const openDrill = useCallback(
    (drill: AnalyticsDrill) => {
      router.push(analyticsResultsHref(drill));
    },
    [router],
  );

  const summaryCards = useMemo(() => {
    if (!category) return [];
    return [
      {
        id: "total",
        label: "Total issues",
        value: category.totalIssues,
        subtitle: `${category.percentOfScoped}% of selected issues`,
        trust: "trusted" as const,
        drill: category.drills.allIssues,
      },
      {
        id: "vehicles",
        label: "Vehicles affected",
        value: category.vehiclesAffected,
        trust: "trusted" as const,
        drill: category.drills.vehicles,
      },
      {
        id: "imeis",
        label: "IMEIs affected",
        value: category.imeisAffected,
        trust: "trusted" as const,
        drill: category.drills.imeis,
      },
      {
        id: "jordan",
        label: "Jordan reports",
        value: category.jordanCount,
        subtitle: `${category.jordanRate}% Jordan rate`,
        trust: "trusted" as const,
        drill: category.drills.jordan,
      },
      {
        id: "replacements",
        label: "Replacement-linked",
        value: category.replacementLinked,
        subtitle: `${category.replacementRate}% of category`,
        trust: "caveat" as const,
        trustNote: "Counts replacements recorded on the visit itself. Older visits with unknown readings are not counted, and a replacement does not prove the fault was solved.",
        drill: category.drills.replacements,
      },
      {
        id: "chronic",
        label: "Chronic pairs (4+)",
        value: category.chronicPairCount,
        subtitle: "High-issue vehicle/IMEI pairs in this category",
        trust: "trusted" as const,
        trustNote: "Counts visits for the same vehicle and device, not repeats of the same fault.",
        drill: category.drills.chronicPairs,
      },
    ];
  }, [category]);

  return (
    <div className="space-y-6">
      <AnalyticsFilterPanel
        title="Investigation"
        description="Pick a failure category to see which vehicles, devices and descriptions are behind it."
        filters={filters}
        onChange={setFilters}
        actions={
          category ? (
            <AnalyticsPrintExportBar
                drill={category.drills.allIssues}
                filterSummary={filterSummary}
                summaryLines={summaryLines}
                printTitle="MNVR Analytics — Investigation"
                getAccessToken={getAccessToken}
                onError={(msg) => pushToast("error", msg)}
                onSuccess={(msg) => pushToast("success", msg)}
              />
          ) : null
        }
        scannedIssues={metrics.scannedIssues}
        truncated={metrics.truncated}
        error={error}
        ready={ready}
        onRetry={() => setAttempt((n) => n + 1)}
      />

      <AnalyticsBody ready={ready} failed={!!error}>

      <section className={`${dashboardPanel} p-4`}>
        <h3 className="text-sm font-semibold text-ink">
          Failure categories
        </h3>
        <p className="mt-1 text-xs text-ink-muted">
          Choose a category to look into.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
          {metrics.overview.map((row) => {
            const active = row.field === selectedField;
            return (
              <button
                key={row.field}
                type="button"
                disabled={loading}
                onClick={() => selectCategory(row.field)}
                className={[
                  "rounded-lg border p-3 text-left transition sm:p-4",
                  active
                    ? "border-accent bg-accent text-on-accent"
                    : "border-line bg-surface hover:bg-subtle",
                ].join(" ")}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{row.shortLabel}</span>
                  <span className={active ? "opacity-80" : ""}>
                    <AnalyticsTrustBadge trust={row.trust} note={row.trustNote} />
                  </span>
                </div>
                <div className="mt-2 text-3xl font-semibold tabular-nums">
                  {loading ? "…" : row.count.toLocaleString()}
                </div>
                <p className={`mt-1 text-xs ${active ? "opacity-80" : "text-ink-muted"}`}>
                  {row.percent}% of selected · rank #{row.rank}
                  {row.momChange == null
                    ? ""
                    : ` · change ${row.momChange > 0 ? "+" : ""}${row.momChange}%`}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {category ? (
        <>
          <section className={`${dashboardPanel} space-y-3 p-4`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs text-ink-muted">
                  Investigation → {category.shortLabel}
                </p>
                <h3 className="mt-1 text-xl font-semibold text-ink">
                  {category.label} analysis
                </h3>
              </div>
              <button
                type="button"
                onClick={() => openDrill(category.drills.allIssues)}
                className="analytics-no-print text-sm font-medium text-accent"
              >
                Open as a full page
              </button>
            </div>
            <p className="text-sm text-ink-soft">{category.summaryText}</p>
            {category.momChange != null ? (
              <p className="text-xs text-ink-muted">
                Change from last month: {category.momChange > 0 ? "+" : ""}
                {category.momChange}% ({category.momLabel})
              </p>
            ) : null}
          </section>

          <InvestigationMetricCards
            metrics={summaryCards}
            loading={loading}
            onSelect={openDrill}
          />

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <section className={`${dashboardPanel} space-y-3 p-4`}>
              <h3 className="text-sm font-semibold text-ink">
                Concentration
              </h3>
              <p className="text-xs text-ink-muted">
                Are problems concentrated in a few vehicles/devices?
              </p>
              <ul className="space-y-2 text-sm">
                <li>
                  <button
                    type="button"
                    className="text-left text-accent underline-offset-2 hover:underline"
                    onClick={() => openDrill(category.drills.top5Vehicles)}
                  >
                    Top 5 vehicles represent {category.concentration.top5VehicleShare}% of{" "}
                    {category.shortLabel} issues →
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="text-left text-accent underline-offset-2 hover:underline"
                    onClick={() => openDrill(category.drills.top10Vehicles)}
                  >
                    Top 10 vehicles represent {category.concentration.top10VehicleShare}% →
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="text-left text-accent underline-offset-2 hover:underline"
                    onClick={() => openDrill(category.drills.top10Imeis)}
                  >
                    Top 10 IMEIs represent {category.concentration.top10ImeiShare}% →
                  </button>
                </li>
              </ul>
            </section>

            <section className={`${dashboardPanel} space-y-3 p-4`}>
              <h3 className="text-sm font-semibold text-ink">
                Replacement overlap
              </h3>
              <div className="flex items-center gap-2">
                <AnalyticsTrustBadge
                  trust="caveat"
                  note="Counts replacements recorded on the visit itself. Older visits with unknown readings are not counted, and a replacement does not prove the fault was solved."
                />
              </div>
              <div className="grid grid-cols-3 gap-2 text-sm">
                <button
                  type="button"
                  onClick={() => openDrill(category.drills.replacements)}
                  className="rounded-lg border border-line p-3 text-left hover:bg-subtle"
                >
                  <div className="text-xs text-ink-muted">Any linked</div>
                  <div className="text-xl font-semibold tabular-nums">
                    {category.replacementLinked}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => openDrill(category.drills.replacementNew)}
                  className="rounded-lg border border-line p-3 text-left hover:bg-subtle"
                >
                  <div className="text-xs text-ink-muted">New</div>
                  <div className="text-xl font-semibold tabular-nums">{category.replacementNew}</div>
                </button>
                <button
                  type="button"
                  onClick={() => openDrill(category.drills.replacementUsed)}
                  className="rounded-lg border border-line p-3 text-left hover:bg-subtle"
                >
                  <div className="text-xs text-ink-muted">Used</div>
                  <div className="text-xl font-semibold tabular-nums">
                    {category.replacementUsed}
                  </div>
                </button>
              </div>
              <p className="text-xs text-ink-muted">
                A replacement does not prove the fault was solved.
              </p>
            </section>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <RankedEntityTable
              title="Top vehicles"
              entityLabel="Vehicle"
              description="Vehicles with the most issues in this failure category."
              rows={category.topVehicles}
              onSelect={openDrill}
            />
            <RankedEntityTable
              title="Top devices"
              entityLabel="IMEI"
              description="Devices with the most issues in this failure category."
              rows={category.topImeis}
              onSelect={openDrill}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <PhraseParetoTable rows={category.phrases} onSelect={openDrill} />
            <MonthlyTrendBars
              points={category.monthlyTrend}
              insufficient={category.trendInsufficient}
              onSelect={openDrill}
            />
          </div>

          <section className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  {category.shortLabel} issues
                </h3>
                <p className="text-xs text-ink-muted">
                  {issueTotal.toLocaleString()} records. The export includes every column.
                </p>
              </div>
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
        </>
      ) : null}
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

export default function InvestigationPage() {
  return (
    <Suspense
      fallback={<div className={`${dashboardPanel} p-6 text-sm text-ink-muted`}>Loading…</div>}
    >
      <InvestigationPageInner />
    </Suspense>
  );
}
