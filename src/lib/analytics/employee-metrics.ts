/**
 * Employee Resolution Analytics — pure aggregation over the scoped Issues set.
 * Ownership/resolution is issues.created_by only (createdById). Soft-deleted
 * rows are excluded here as a safety net; fetchAnalyticsIssues already omits them.
 */

import type { Issue, IssueQueryFilters } from "@/types/issue";
import type { AnalyticsDrill, AnalyticsKpiCard } from "@/types/analytics";
import { calendarMonthBounds } from "@/lib/analytics/analytics-core";

export const UNASSIGNED_EMPLOYEE_ID = "__unassigned__";
export const UNASSIGNED_EMPLOYEE_LABEL = "(unassigned)";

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

function inRange(iso: string | null | undefined, from: string, to: string): boolean {
  if (!iso) return false;
  return iso >= from && iso <= to;
}

/** MoM %; null when previous month is 0 (no fake +100%). */
export function monthOverMonthChange(thisMonth: number, previousMonth: number): number | null {
  if (previousMonth === 0) return null;
  return Math.round(((thisMonth - previousMonth) / previousMonth) * 1000) / 10;
}

export function employeeIdentity(issue: Issue): { id: string; name: string } {
  const id = (issue.createdById ?? "").trim();
  if (!id) return { id: UNASSIGNED_EMPLOYEE_ID, name: UNASSIGNED_EMPLOYEE_LABEL };
  const name = (issue.createdByName ?? "").trim() || "Unknown User";
  return { id, name };
}

function employeeDrill(
  baseFilters: IssueQueryFilters,
  employeeId: string,
  employeeName: string,
  breadcrumb: string[],
  title: string,
  extraFilters?: IssueQueryFilters,
): AnalyticsDrill {
  const assigned = employeeId !== UNASSIGNED_EMPLOYEE_ID;
  const filters: IssueQueryFilters = {
    ...baseFilters,
    ...extraFilters,
  };
  if (assigned) {
    filters.createdById = employeeId;
    if (employeeName !== UNASSIGNED_EMPLOYEE_LABEL) {
      filters.createdBy = employeeName;
    } else {
      delete filters.createdBy;
    }
  } else {
    delete filters.createdBy;
    delete filters.createdById;
  }
  return drill(title, breadcrumb, filters, {
    requireCreatedById: assigned ? employeeId : undefined,
    requireEmptyCreatedBy: assigned ? undefined : true,
    trust: "trusted",
    trustNote: assigned
      ? "Employee ownership is issues.created_by (the creator is the resolver)."
      : "Issues with no created_by value.",
  });
}

export type EmployeeResolver = {
  id: string;
  name: string;
  allTime: number;
  thisMonth: number;
};

export type EmployeeRankRow = {
  rank: number;
  id: string;
  name: string;
  allTime: number;
  thisMonth: number;
  previousMonth: number;
  momChange: number | null;
  percentOfTotal: number;
  drill: AnalyticsDrill;
  drillThisMonth: AnalyticsDrill;
  drillPreviousMonth: AnalyticsDrill;
};

export type EmployeeMetrics = {
  generatedAt: string;
  scannedIssues: number;
  truncated: boolean;
  baseFilters: IssueQueryFilters;
  empty: boolean;
  monthLabels: { thisMonth: string; previousMonth: string };
  summary: {
    totalIssues: number;
    thisMonth: number;
    previousMonth: number;
    employeeCount: number;
  };
  topResolver: EmployeeResolver | null;
  topResolverThisMonth: EmployeeResolver | null;
  ranking: EmployeeRankRow[];
  kpis: AnalyticsKpiCard[];
  drills: {
    allIssues: AnalyticsDrill;
    thisMonth: AnalyticsDrill;
    previousMonth: AnalyticsDrill;
  };
  trustNotes: string[];
};

/** Pure aggregation over already-fetched filtered issues (no DB). */
export function computeEmployeeMetrics(
  issues: Issue[],
  baseFilters: IssueQueryFilters,
  truncated: boolean,
  now = new Date(),
): EmployeeMetrics {
  const breadcrumbRoot = ["Analytics", "Employees"];
  const active = issues.filter((issue) => !issue.deletedAt);
  const totalIssues = active.length;
  const months = calendarMonthBounds(now);

  const thisMonthIssues = active.filter((i) => inRange(i.createdAt, months.thisFrom, months.thisTo));
  const previousMonthIssues = active.filter((i) =>
    inRange(i.createdAt, months.prevFrom, months.prevTo),
  );

  type Acc = { id: string; name: string; allTime: number; thisMonth: number; previousMonth: number };
  const map = new Map<string, Acc>();

  for (const issue of active) {
    const { id, name } = employeeIdentity(issue);
    const existing = map.get(id);
    if (!existing) {
      map.set(id, {
        id,
        name,
        allTime: 1,
        thisMonth: inRange(issue.createdAt, months.thisFrom, months.thisTo) ? 1 : 0,
        previousMonth: inRange(issue.createdAt, months.prevFrom, months.prevTo) ? 1 : 0,
      });
      continue;
    }
    existing.allTime += 1;
    if (inRange(issue.createdAt, months.thisFrom, months.thisTo)) existing.thisMonth += 1;
    if (inRange(issue.createdAt, months.prevFrom, months.prevTo)) existing.previousMonth += 1;
    if (issue.createdAt && (!existing.name || existing.name === UNASSIGNED_EMPLOYEE_LABEL)) {
      existing.name = name;
    }
  }

  const sorted = [...map.values()].sort(
    (a, b) => b.allTime - a.allTime || a.name.localeCompare(b.name),
  );

  const ranking: EmployeeRankRow[] = sorted.map((row, index) => ({
    rank: index + 1,
    id: row.id,
    name: row.name,
    allTime: row.allTime,
    thisMonth: row.thisMonth,
    previousMonth: row.previousMonth,
    momChange: monthOverMonthChange(row.thisMonth, row.previousMonth),
    percentOfTotal: pct(row.allTime, totalIssues),
    drill: employeeDrill(
      baseFilters,
      row.id,
      row.name,
      [...breadcrumbRoot, row.name],
      `Issues — ${row.name}`,
    ),
    drillThisMonth: employeeDrill(
      baseFilters,
      row.id,
      row.name,
      [...breadcrumbRoot, row.name, months.labelThis],
      `${row.name} — ${months.labelThis}`,
      { createdFrom: months.thisFrom, createdTo: months.thisTo },
    ),
    drillPreviousMonth: employeeDrill(
      baseFilters,
      row.id,
      row.name,
      [...breadcrumbRoot, row.name, months.labelPrev],
      `${row.name} — ${months.labelPrev}`,
      { createdFrom: months.prevFrom, createdTo: months.prevTo },
    ),
  }));

  const topResolver = ranking[0]
    ? {
        id: ranking[0].id,
        name: ranking[0].name,
        allTime: ranking[0].allTime,
        thisMonth: ranking[0].thisMonth,
      }
    : null;

  const thisMonthSorted = [...ranking].sort(
    (a, b) => b.thisMonth - a.thisMonth || b.allTime - a.allTime || a.name.localeCompare(b.name),
  );
  const topThisMonthRow = thisMonthSorted.find((r) => r.thisMonth > 0) ?? null;
  const topResolverThisMonth = topThisMonthRow
    ? {
        id: topThisMonthRow.id,
        name: topThisMonthRow.name,
        allTime: topThisMonthRow.allTime,
        thisMonth: topThisMonthRow.thisMonth,
      }
    : null;

  const allIssues = drill("All issues", breadcrumbRoot, baseFilters);
  const thisMonthDrill = drill(
    `Issues — ${months.labelThis}`,
    [...breadcrumbRoot, months.labelThis],
    { ...baseFilters, createdFrom: months.thisFrom, createdTo: months.thisTo },
    { trustNote: "Calendar month uses issue created_at (UTC)." },
  );
  const previousMonthDrill = drill(
    `Issues — ${months.labelPrev}`,
    [...breadcrumbRoot, months.labelPrev],
    { ...baseFilters, createdFrom: months.prevFrom, createdTo: months.prevTo },
    { trustNote: "Calendar month uses issue created_at (UTC)." },
  );

  const kpis: AnalyticsKpiCard[] = [
    {
      id: "total",
      label: "Total Issues",
      value: totalIssues,
      format: "count",
      trust: "trusted",
      subtitle: "Scoped issues owned via created_by",
      drill: allIssues,
    },
    {
      id: "thisMonth",
      label: "Issues This Month",
      value: thisMonthIssues.length,
      format: "count",
      trust: "trusted",
      subtitle: months.labelThis,
      drill: thisMonthDrill,
    },
    {
      id: "employees",
      label: "Number of Employees",
      value: ranking.length,
      format: "count",
      trust: "trusted",
      subtitle: ranking.length === 1 ? "Distinct created_by value" : "Distinct created_by values",
      drill: allIssues,
    },
    {
      id: "topResolver",
      label: "Top Resolver",
      value: topResolver?.allTime ?? 0,
      format: "count",
      trust: "trusted",
      trustNote: "Highest all-time count in the current filter scope (created_by).",
      subtitle: topResolver
        ? `${topResolver.name} · ${topResolver.thisMonth} this month (${months.labelThis})`
        : "No issues in scope",
      drill: topResolver
        ? employeeDrill(
            baseFilters,
            topResolver.id,
            topResolver.name,
            [...breadcrumbRoot, "Top Resolver", topResolver.name],
            `Top resolver — ${topResolver.name}`,
          )
        : allIssues,
    },
    {
      id: "topResolverThisMonth",
      label: "Top Resolver This Month",
      value: topResolverThisMonth?.thisMonth ?? 0,
      format: "count",
      trust: "trusted",
      trustNote: "Highest created_at count in the current UTC calendar month — not the all-time leader.",
      subtitle: topResolverThisMonth
        ? `${topResolverThisMonth.name} · ${topResolverThisMonth.allTime} all-time in scope`
        : `No issues in ${months.labelThis}`,
      drill: topResolverThisMonth
        ? employeeDrill(
            baseFilters,
            topResolverThisMonth.id,
            topResolverThisMonth.name,
            [...breadcrumbRoot, "Top Resolver This Month", topResolverThisMonth.name],
            `Top resolver this month — ${topResolverThisMonth.name}`,
            { createdFrom: months.thisFrom, createdTo: months.thisTo },
          )
        : thisMonthDrill,
    },
  ];

  return {
    generatedAt: now.toISOString(),
    scannedIssues: issues.length,
    truncated,
    baseFilters,
    empty: totalIssues === 0,
    monthLabels: { thisMonth: months.labelThis, previousMonth: months.labelPrev },
    summary: {
      totalIssues,
      thisMonth: thisMonthIssues.length,
      previousMonth: previousMonthIssues.length,
      employeeCount: ranking.length,
    },
    topResolver,
    topResolverThisMonth,
    ranking,
    kpis,
    drills: {
      allIssues,
      thisMonth: thisMonthDrill,
      previousMonth: previousMonthDrill,
    },
    trustNotes: [
      "Employee ownership is issues.created_by only — the creator is treated as the resolver.",
      "Soft-deleted issues are excluded (same as Issues / other Analytics modules).",
      "All-time, this month, and previous month are computed from the active filter scope. A This Month date filter means previous-month counts in that scan will be zero.",
      "This Month / Previous Month use UTC calendar months on issue created_at.",
      "Month-over-month is n/a when the previous month has zero issues (no fake +100%).",
    ],
  };
}
