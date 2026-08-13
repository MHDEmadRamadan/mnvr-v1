import type { Issue, IssueQueryFilters } from "@/types/issue";
import type {
  AnalyticsDrill,
  AnalyticsKpiCard,
  CommandCenterMetrics,
  FailureCategoryBreakdown,
} from "@/types/analytics";
import {
  FAILURE_CATEGORY_DEFS,
  buildPairRows,
  calendarMonthBounds,
  countInCreatedRange,
  fieldHasValue,
  issueHasAnyReplacement,
  topFailurePhrase,
} from "@/lib/analytics/analytics-core";
import { ISSUES_MAX_EXPORT_ROWS } from "@/lib/issues-query";

function baseDrill(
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

/** Pure aggregation over already-fetched filtered issues (no DB). */
export function computeCommandCenterMetrics(
  issues: Issue[],
  baseFilters: IssueQueryFilters,
  truncated: boolean,
  now = new Date(),
): CommandCenterMetrics {
  const total = issues.length;
  const months = calendarMonthBounds(now);
  const thisMonth = countInCreatedRange(issues, months.thisFrom, months.thisTo);
  const prevMonth = countInCreatedRange(issues, months.prevFrom, months.prevTo);
  // Align with Investigation: no fake +100% when prior month has zero rows.
  const mom =
    prevMonth === 0
      ? null
      : Math.round(((thisMonth - prevMonth) / prevMonth) * 1000) / 10;

  const jordanCount = issues.filter((i) => i.jordanReported).length;
  const replacementCount = issues.filter(issueHasAnyReplacement).length;
  const replacementRate = total === 0 ? 0 : (replacementCount / total) * 100;

  const chronicPairs = buildPairRows(issues, 4);
  const top = topFailurePhrase(issues);

  const failureCategories: FailureCategoryBreakdown[] = FAILURE_CATEGORY_DEFS.map((def) => {
    const count = issues.filter((i) => fieldHasValue(i, def.field)).length;
    return {
      field: def.field,
      label: def.shortLabel,
      count,
      drill: baseDrill(
        def.label,
        ["Analytics", "Command Center", "Failure Category", def.shortLabel],
        baseFilters,
        {
          requireNonEmpty: def.field,
          trust: "trusted",
          trustNote:
            "Counts issues with a non-empty value in this component field (free-text; synonyms not merged).",
        },
      ),
    };
  });

  const kpis: AnalyticsKpiCard[] = [
    {
      id: "total",
      label: "Total Issues",
      value: total,
      format: "count",
      trust: "trusted",
      subtitle: truncated ? `Scanned cap ${ISSUES_MAX_EXPORT_ROWS.toLocaleString()}` : undefined,
      drill: baseDrill("All Issues", ["Analytics", "Command Center", "Total Issues"], baseFilters),
    },
    {
      id: "mom",
      label: "Monthly Growth",
      value: mom ?? 0,
      format: "percent",
      trust: "trusted",
      trustNote:
        mom == null
          ? "MoM is not available when the previous calendar month has zero issues in scope."
          : undefined,
      subtitle:
        mom == null
          ? `${months.labelThis}: ${thisMonth} vs ${months.labelPrev}: ${prevMonth} · MoM n/a`
          : `${months.labelThis}: ${thisMonth} vs ${months.labelPrev}: ${prevMonth} · ${mom > 0 ? "+" : ""}${mom}%`,
      drill: baseDrill(
        `Issues — ${months.labelThis}`,
        ["Analytics", "Command Center", "Monthly Growth", months.labelThis],
        {
          ...baseFilters,
          createdFrom: months.thisFrom,
          createdTo: months.thisTo,
        },
      ),
    },
    {
      id: "topFailure",
      label: "Top Failure Category",
      value: top?.count ?? 0,
      format: "count",
      trust: "caveat",
      trustNote: "Most frequent non-empty component failure phrase (free-text).",
      subtitle: top?.label ?? "No failure phrases",
      drill: top
        ? (() => {
            const match = FAILURE_CATEGORY_DEFS.find((d) =>
              top.label.startsWith(`${d.shortLabel}:`),
            );
            const phrase = match ? top.label.slice(match.shortLabel.length + 2).trim() : top.label;
            const field = match?.field;
            const filters: IssueQueryFilters = { ...baseFilters };
            if (field === "pmmIssue") filters.pmmIssue = phrase;
            else if (field === "motherboardIssue") filters.motherboardIssue = phrase;
            else if (field === "ssdIssue") filters.ssdIssue = phrase;
            else if (field === "otherIssue") filters.otherIssue = phrase;
            return baseDrill(
              `Failure: ${top.label}`,
              ["Analytics", "Command Center", "Top Failure", top.label],
              filters,
              {
                trust: "caveat",
                trustNote: "Filtered with contains-match on the failure phrase (Issues filter semantics).",
              },
            );
          })()
        : baseDrill("All Issues", ["Analytics", "Command Center", "Top Failure"], baseFilters),
    },
    {
      id: "jordan",
      label: "Jordan Reports",
      value: jordanCount,
      format: "count",
      trust: "trusted",
      subtitle: total === 0 ? undefined : `${((jordanCount / total) * 100).toFixed(1)}% of issues`,
      drill: baseDrill(
        "Jordan-reported Issues",
        ["Analytics", "Command Center", "Jordan Reports"],
        { ...baseFilters, jordanReported: true },
      ),
    },
    {
      id: "replacementRate",
      label: "Replacement Rate",
      value: Math.round(replacementRate * 10) / 10,
      format: "percent",
      trust: "caveat",
      trustNote:
        "Share of issues whose latest device replacement snapshot has any active replacement (NEW/USED or change flags). Not historical part installs at issue time.",
      subtitle: `${replacementCount} of ${total} issues`,
      drill: baseDrill(
        "Issues with any active replacement",
        ["Analytics", "Command Center", "Replacement Rate"],
        baseFilters,
        {
          requireAnyReplacement: true,
          trust: "caveat",
          trustNote:
            "Result set is filtered in Analytics to issues with any active replacement on the latest snapshot.",
        },
      ),
    },
    {
      id: "chronicPairs",
      label: "Chronic Pairs (4+)",
      value: chronicPairs.length,
      format: "count",
      trust: "trusted",
      trustNote:
        "Vehicle+IMEI pairs whose shared repeat_count is ≥ 4 (total active issues for that pair — not same-failure recurrence).",
      subtitle: "High-issue vehicle/IMEI pairs",
      drill: baseDrill(
        "Chronic Vehicle+IMEI Pairs (repeat ≥ 4)",
        ["Analytics", "Command Center", "Chronic Pairs"],
        baseFilters,
        {
          view: "pairs",
          pairMinRepeat: 4,
          trust: "trusted",
          trustNote:
            "repeat_count is total issues for the (vehicle-at-issue-time, IMEI) pair — not proof the same failure repeated.",
        },
      ),
    },
  ];

  return {
    generatedAt: now.toISOString(),
    scannedIssues: total,
    truncated,
    baseFilters,
    kpis,
    failureCategories,
    topFailureLabel: top?.label ?? null,
    topFailureCount: top?.count ?? 0,
  };
}
