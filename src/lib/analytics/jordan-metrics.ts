/**
 * Jordan Analytics — pure aggregation over the scoped Issues set.
 * All metrics are computed from the already-filtered issue list (same filter
 * pipeline as Investigation / Reliability). No separate Jordan schema.
 */

import type { Issue, IssueQueryFilters } from "@/types/issue";
import type { AnalyticsDrill, AnalyticsKpiCard, FailureCategoryField } from "@/types/analytics";
import {
  FAILURE_CATEGORY_DEFS,
  NO_IMEI_LABEL,
  NO_VEHICLE_LABEL,
  fieldHasValue,
  withEntityFilters,
} from "@/lib/analytics/analytics-core";
import { CHRONIC_REPEAT_THRESHOLD } from "@/lib/analytics/reliability-metrics";
import type { MonthTrendPoint, RankedEntity } from "@/lib/analytics/investigation-metrics";

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pct(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

function drill(
  title: string,
  breadcrumb: string[],
  filters: IssueQueryFilters,
  extra?: Partial<AnalyticsDrill>,
): AnalyticsDrill {
  return {
    title,
    breadcrumb,
    filters: { ...filters },
    trust: "trusted",
    ...extra,
  };
}

function monthKey(iso: string): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthBoundsFromKey(key: string): { from: string; to: string; label: string } {
  const [ys, ms] = key.split("-");
  const y = Number(ys);
  const m = Number(ms) - 1;
  const from = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0)).toISOString();
  const to = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999)).toISOString();
  return { from, to, label: `${MONTH_NAMES[m] ?? ms} ${y}` };
}

function lastTwelveMonthKeys(reference = new Date()): string[] {
  const keys: string[] = [];
  const y = reference.getUTCFullYear();
  const m = reference.getUTCMonth();
  for (let i = 11; i >= 0; i--) {
    const dt = new Date(Date.UTC(y, m - i, 1));
    keys.push(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  return keys;
}

function countByKey(
  issues: Issue[],
  accessor: (issue: Issue) => string,
): { key: string; label: string; count: number }[] {
  const map = new Map<string, { label: string; count: number }>();
  for (const issue of issues) {
    const label = accessor(issue);
    const key = label.trim().toLowerCase();
    const existing = map.get(key);
    if (!existing) map.set(key, { label, count: 1 });
    else existing.count += 1;
  }
  return [...map.entries()]
    .map(([key, row]) => ({ key, label: row.label, count: row.count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function hasNamedHandler(issue: Issue): boolean {
  return Boolean(issue.jordanReviewedBy?.trim());
}

function hasNote(issue: Issue): boolean {
  return Boolean(issue.jordanReportNote?.trim());
}

export type JordanCategoryRow = {
  field: FailureCategoryField;
  shortLabel: string;
  label: string;
  count: number;
  percentOfJordan: number;
  drill: AnalyticsDrill;
};

export type JordanMetrics = {
  generatedAt: string;
  scannedIssues: number;
  truncated: boolean;
  baseFilters: IssueQueryFilters;
  empty: boolean;
  summary: {
    scopedTotal: number;
    jordanReports: number;
    jordanReportingRate: number;
    withNote: number;
    withNamedHandler: number;
    chronicJordan: number;
  };
  kpis: AnalyticsKpiCard[];
  categories: JordanCategoryRow[];
  topVehicles: RankedEntity[];
  topImeis: RankedEntity[];
  monthlyTrend: MonthTrendPoint[];
  trendInsufficient: boolean;
  drills: {
    allJordan: AnalyticsDrill;
  };
  trustNotes: string[];
};

/** Pure aggregation over already-fetched filtered issues (no DB). */
export function computeJordanMetrics(
  issues: Issue[],
  baseFilters: IssueQueryFilters,
  truncated: boolean,
  now = new Date(),
): JordanMetrics {
  const breadcrumbRoot = ["Analytics", "Jordan"];
  const scopedTotal = issues.length;
  const jordanIssues = issues.filter((i) => i.jordanReported);
  const jordanReports = jordanIssues.length;
  const jordanReportingRate = pct(jordanReports, scopedTotal);
  const withNote = jordanIssues.filter(hasNote).length;
  const withNamedHandler = jordanIssues.filter(hasNamedHandler).length;
  const chronicJordan = jordanIssues.filter(
    (i) => (i.repeatCount ?? 0) >= CHRONIC_REPEAT_THRESHOLD,
  ).length;

  const jordanFilters: IssueQueryFilters = { ...baseFilters, jordanReported: true };

  const allJordan = drill("Jordan-reported Issues", [...breadcrumbRoot, "All Reports"], jordanFilters);

  const withNoteDrill = drill(
    "Jordan reports with note",
    [...breadcrumbRoot, "With Note"],
    jordanFilters,
    {
      requireJordanHasNote: true,
      trust: "trusted",
      trustNote: "Non-empty jordan_report_note on currently reported issues.",
    },
  );

  const namedHandlerDrill = drill(
    "Jordan reports with named handler",
    [...breadcrumbRoot, "Named Handler"],
    jordanFilters,
    {
      requireJordanNamedHandler: true,
      trust: "caveat",
      trustNote:
        "Free-text jordan_reviewed_by is present — not a formal review workflow or SLA.",
    },
  );

  const chronicDrill = drill(
    "Chronic Jordan issues (4 or more visits)",
    [...breadcrumbRoot, "Chronic"],
    jordanFilters,
    {
      repeatCountMin: CHRONIC_REPEAT_THRESHOLD,
      trust: "trusted",
      trustNote:
        "Chronic means the same vehicle and device came back often (4 or more visits), not repeats of the same fault.",
    },
  );

  const kpis: AnalyticsKpiCard[] = [
    {
      id: "jordanReports",
      label: "Jordan Reports",
      value: jordanReports,
      format: "count",
      trust: "trusted",
      subtitle: scopedTotal === 0 ? undefined : `${jordanReportingRate}% of selected issues`,
      drill: allJordan,
    },
    {
      id: "jordanReportingRate",
      label: "Jordan Reporting Rate",
      value: jordanReportingRate,
      format: "percent",
      trust: "trusted",
      subtitle: `${jordanReports} of ${scopedTotal} issues`,
      drill: allJordan,
    },
    {
      id: "withNote",
      label: "Reports With Note",
      value: withNote,
      format: "count",
      trust: "trusted",
      subtitle:
        jordanReports === 0 ? undefined : `${pct(withNote, jordanReports)}% of Jordan reports`,
      drill: withNoteDrill,
    },
    {
      id: "withNamedHandler",
      label: "Reports With Named Handler",
      value: withNamedHandler,
      format: "count",
      trust: "caveat",
      trustNote:
        "Named handler = non-empty jordan_reviewed_by free text — not formal review status.",
      subtitle:
        jordanReports === 0
          ? undefined
          : `${pct(withNamedHandler, jordanReports)}% of Jordan reports`,
      drill: namedHandlerDrill,
    },
    {
      id: "chronicJordan",
      label: "Chronic Jordan Issues",
      value: chronicJordan,
      format: "count",
      trust: "trusted",
      trustNote:
        "Issues reported to Jordan whose vehicle+IMEI pair has 4 or more visits.",
      subtitle: jordanReports === 0 ? undefined : `${pct(chronicJordan, jordanReports)}% of Jordan`,
      drill: chronicDrill,
    },
  ];

  const categories: JordanCategoryRow[] = FAILURE_CATEGORY_DEFS.map((def) => {
    const count = jordanIssues.filter((i) => fieldHasValue(i, def.field)).length;
    return {
      field: def.field,
      shortLabel: def.shortLabel,
      label: def.label,
      count,
      percentOfJordan: pct(count, jordanReports),
      drill: drill(
        `Jordan + ${def.shortLabel}`,
        [...breadcrumbRoot, def.shortLabel],
        jordanFilters,
        {
          requireNonEmpty: def.field,
          trust: "caveat",
          trustNote:
            "Category counts are non-exclusive — one issue can appear in multiple categories.",
        },
      ),
    };
  });

  const vehicleRanks = countByKey(
    jordanIssues,
    (i) => (i.vehicleNumber ?? "").trim() || NO_VEHICLE_LABEL,
  );
  const imeiRanks = countByKey(
    jordanIssues,
    (i) => (i.deviceImei ?? "").trim() || NO_IMEI_LABEL,
  );

  const topVehicles: RankedEntity[] = vehicleRanks.slice(0, 15).map((row) => {
    const { filters, extra } = withEntityFilters(jordanFilters, row.label);
    return {
      key: row.key,
      label: row.label,
      count: row.count,
      percent: pct(row.count, jordanReports),
      drill: drill(
        `Jordan — vehicle ${row.label}`,
        [...breadcrumbRoot, "Vehicle", row.label],
        filters,
        extra,
      ),
    };
  });

  const topImeis: RankedEntity[] = imeiRanks.slice(0, 15).map((row) => {
    const { filters, extra } = withEntityFilters(jordanFilters, undefined, row.label);
    return {
      key: row.key,
      label: row.label,
      count: row.count,
      percent: pct(row.count, jordanReports),
      drill: drill(
        `Jordan — IMEI ${row.label}`,
        [...breadcrumbRoot, "IMEI", row.label],
        filters,
        extra,
      ),
    };
  });

  const monthKeys = lastTwelveMonthKeys(now);
  const monthCounts = new Map<string, number>();
  for (const issue of jordanIssues) {
    if (!issue.createdAt) continue;
    const key = monthKey(issue.createdAt);
    if (!key) continue;
    monthCounts.set(key, (monthCounts.get(key) ?? 0) + 1);
  }
  const monthsWithData = monthKeys.filter((k) => (monthCounts.get(k) ?? 0) > 0).length;
  const trendInsufficient = jordanReports < 5 || monthsWithData < 2;

  const monthlyTrend: MonthTrendPoint[] = monthKeys.map((key) => {
    const bounds = monthBoundsFromKey(key);
    const count = monthCounts.get(key) ?? 0;
    return {
      key,
      label: bounds.label,
      count,
      from: bounds.from,
      to: bounds.to,
      drill: drill(
        `Jordan — ${bounds.label}`,
        [...breadcrumbRoot, "Trend", bounds.label],
        {
          ...jordanFilters,
          createdFrom: bounds.from,
          createdTo: bounds.to,
        },
        {
          trust: "trusted",
          trustNote: "Trend buckets use issue created_at (not jordan_reported_at).",
        },
      ),
    };
  });

  return {
    generatedAt: now.toISOString(),
    scannedIssues: scopedTotal,
    truncated,
    baseFilters,
    empty: jordanReports === 0,
    summary: {
      scopedTotal,
      jordanReports,
      jordanReportingRate,
      withNote,
      withNamedHandler,
      chronicJordan,
    },
    kpis,
    categories,
    topVehicles,
    topImeis,
    monthlyTrend,
    trendInsufficient,
    drills: { allJordan },
    trustNotes: [
      "All numbers follow the filters above, including the date.",
      "jordan_reviewed_by is free-text named handler, not a formal review workflow.",
      "Monthly trend uses issue created_at, not jordan_reported_at.",
      "Chronic means the same vehicle and device came back often (4 or more visits), not repeats of the same fault.",
      "Failure categories are non-exclusive — one issue may count in multiple categories.",
    ],
  };
}
