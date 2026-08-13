"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import type { Issue } from "@/types/issue";
import type { AnalyticsDrill, FailureCategoryField } from "@/types/analytics";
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
import { IssueFilters } from "@/components/IssueFilters";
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

  const [issuePage, setIssuePage] = useState(1);
  const [issueItems, setIssueItems] = useState<Issue[]>([]);
  const [issueTotal, setIssueTotal] = useState(0);
  const [issuesLoading, setIssuesLoading] = useState(false);
  const [viewIssue, setViewIssue] = useState<Issue | null>(null);
  const { toasts, pushToast } = useToasts();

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
      `Total Issues: ${category.totalIssues}`,
      `Vehicles: ${category.vehiclesAffected}`,
      `IMEIs: ${category.imeisAffected}`,
      `Jordan: ${category.jordanCount}`,
      `Replacement: ${category.replacementLinked}`,
      `Chronic Pairs: ${category.chronicPairCount}`,
      `NEW replacements: ${category.replacementNew}`,
      `USED replacements: ${category.replacementUsed}`,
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
          setError(e instanceof Error ? e.message : "Failed to load investigation metrics");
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

  useEffect(() => {
    if (!isAdmin || loading) return;
    const drill = metrics.categories[selectedField]?.drills.allIssues;
    if (!drill) return;
    let cancelled = false;
    /* eslint-disable react-hooks/set-state-in-effect -- loading category issue list */
    setIssuesLoading(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    void (async () => {
      try {
        const result = await fetchAnalyticsQuery(getAccessToken, drill, issuePage, PAGE_SIZE);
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
  }, [isAdmin, loading, selectedField, issuePage, metrics.categories, getAccessToken]);

  const openDrill = useCallback(
    (drill: AnalyticsDrill) => {
      router.push(analyticsResultsHref(drill));
    },
    [router],
  );

  function resetFilters() {
    setFilters(defaultFilterState());
    setIssuePage(1);
  }

  const summaryCards = useMemo(() => {
    if (!category) return [];
    return [
      {
        id: "total",
        label: "Total Issues",
        value: category.totalIssues,
        subtitle: `${category.percentOfScoped}% of scoped issues`,
        trust: "trusted" as const,
        drill: category.drills.allIssues,
      },
      {
        id: "vehicles",
        label: "Vehicles Affected",
        value: category.vehiclesAffected,
        trust: "trusted" as const,
        drill: category.drills.vehicles,
      },
      {
        id: "imeis",
        label: "IMEIs Affected",
        value: category.imeisAffected,
        trust: "trusted" as const,
        drill: category.drills.imeis,
      },
      {
        id: "jordan",
        label: "Jordan Reports",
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
        trustNote: "Latest replacement snapshot — not issue-time causation.",
        drill: category.drills.replacements,
      },
      {
        id: "chronic",
        label: "Chronic Pairs (4+)",
        value: category.chronicPairCount,
        subtitle: "High-issue vehicle/IMEI pairs in this category",
        trust: "trusted" as const,
        trustNote: "repeat_count = pair volume, not same-failure recurrence.",
        drill: category.drills.chronicPairs,
      },
    ];
  }, [category]);

  return (
    <div className="space-y-6">
      <section className={`${dashboardPanel} space-y-3 p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              Investigation Workspace
            </h2>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              Start from a failure category and drill into vehicles, IMEIs, phrases, overlaps, and
              issue records.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {category ? (
              <AnalyticsPrintExportBar
                drill={category.drills.allIssues}
                filterSummary={filterSummary}
                summaryLines={summaryLines}
                printTitle="MNVR Analytics — Investigation"
                getAccessToken={getAccessToken}
                onError={(msg) => pushToast("error", msg)}
                onSuccess={(msg) => pushToast("success", msg)}
              />
            ) : null}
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
          Filters apply live (same engine as Issues: OR within field, AND across fields). Metrics and
          the underlying table always use the same filtered dataset.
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

      <section className={`${dashboardPanel} p-4`}>
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          Failure categories
        </h3>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          Click a category to set the investigation context.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {metrics.overview.map((row) => {
            const active = row.field === selectedField;
            return (
              <button
                key={row.field}
                type="button"
                disabled={loading}
                onClick={() => selectCategory(row.field)}
                className={[
                  "rounded-xl border p-4 text-left transition",
                  active
                    ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                    : "border-zinc-200 bg-white hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:hover:bg-zinc-900",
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
                <p className={`mt-1 text-xs ${active ? "opacity-80" : "text-zinc-500"}`}>
                  {row.percent}% of scoped · Rank #{row.rank}
                  {row.momChange == null
                    ? ""
                    : ` · MoM ${row.momChange > 0 ? "+" : ""}${row.momChange}%`}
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
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Investigation → {category.shortLabel}
                </p>
                <h3 className="mt-1 text-xl font-semibold text-zinc-900 dark:text-zinc-50">
                  {category.label} analysis
                </h3>
              </div>
              <button
                type="button"
                onClick={() => openDrill(category.drills.allIssues)}
                className="analytics-no-print text-sm font-medium text-blue-700 dark:text-blue-300"
              >
                Open full result workspace →
              </button>
            </div>
            <p className="text-sm text-zinc-600 dark:text-zinc-300">{category.summaryText}</p>
            {category.momChange != null ? (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                MoM change: {category.momChange > 0 ? "+" : ""}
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
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                Concentration
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Are problems concentrated in a few vehicles/devices?
              </p>
              <ul className="space-y-2 text-sm">
                <li>
                  <button
                    type="button"
                    className="text-left text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                    onClick={() => openDrill(category.drills.top5Vehicles)}
                  >
                    Top 5 vehicles represent {category.concentration.top5VehicleShare}% of{" "}
                    {category.shortLabel} issues →
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="text-left text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                    onClick={() => openDrill(category.drills.top10Vehicles)}
                  >
                    Top 10 vehicles represent {category.concentration.top10VehicleShare}% →
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className="text-left text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                    onClick={() => openDrill(category.drills.top10Imeis)}
                  >
                    Top 10 IMEIs represent {category.concentration.top10ImeiShare}% →
                  </button>
                </li>
              </ul>
            </section>

            <section className={`${dashboardPanel} space-y-3 p-4`}>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                Replacement overlap
              </h3>
              <div className="flex items-center gap-2">
                <AnalyticsTrustBadge
                  trust="caveat"
                  note="Latest device replacement snapshot — not historical causation."
                />
              </div>
              <div className="grid grid-cols-3 gap-2 text-sm">
                <button
                  type="button"
                  onClick={() => openDrill(category.drills.replacements)}
                  className="rounded-lg border border-zinc-200 p-3 text-left hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
                >
                  <div className="text-xs text-zinc-500">Any linked</div>
                  <div className="text-xl font-semibold tabular-nums">
                    {category.replacementLinked}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => openDrill(category.drills.replacementNew)}
                  className="rounded-lg border border-zinc-200 p-3 text-left hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
                >
                  <div className="text-xs text-zinc-500">NEW</div>
                  <div className="text-xl font-semibold tabular-nums">{category.replacementNew}</div>
                </button>
                <button
                  type="button"
                  onClick={() => openDrill(category.drills.replacementUsed)}
                  className="rounded-lg border border-zinc-200 p-3 text-left hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
                >
                  <div className="text-xs text-zinc-500">USED</div>
                  <div className="text-xl font-semibold tabular-nums">
                    {category.replacementUsed}
                  </div>
                </button>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Does not claim replacements solved the issue.
              </p>
            </section>
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <RankedEntityTable
              title="Top vehicles"
              description="Vehicles with the most issues in this failure category."
              rows={category.topVehicles}
              onSelect={openDrill}
            />
            <RankedEntityTable
              title="Top IMEIs / devices"
              description="Devices with the most issues in this failure category. Assignment history is available later in Entity Explorer."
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
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  Underlying {category.shortLabel} issues
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {issueTotal.toLocaleString()} records — same filter scope as metrics. View opens the
                  existing Issue Drawer (full record). Export includes all Issues columns for the
                  filtered set.
                </p>
              </div>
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
        </>
      ) : null}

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

export default function InvestigationPage() {
  return (
    <Suspense
      fallback={<div className={`${dashboardPanel} p-6 text-sm text-zinc-500`}>Loading…</div>}
    >
      <InvestigationPageInner />
    </Suspense>
  );
}
