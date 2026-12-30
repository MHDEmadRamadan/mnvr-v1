import type { Issue, IssueQueryFilters } from "@/types/issue";
import type {
  AnalyticsDrill,
  AnalyticsTrust,
  FailureCategoryField,
} from "@/types/analytics";
import { isReplacementActive } from "@/types/replacements";
import {
  FAILURE_CATEGORY_DEFS,
  NO_IMEI_LABEL,
  NO_VEHICLE_LABEL,
  buildPairRows,
  calendarMonthBounds,
  countInCreatedRange,
  fieldHasValue,
  issueHasAnyReplacement,
  withEntityFilters,
} from "@/lib/analytics/analytics-core";

export type RankedEntity = {
  key: string;
  label: string;
  count: number;
  percent: number;
  drill: AnalyticsDrill;
};

export type PhraseRank = {
  phrase: string;
  count: number;
  percent: number;
  cumulativePercent: number;
  drill: AnalyticsDrill;
};

export type MonthTrendPoint = {
  key: string;
  label: string;
  count: number;
  from: string;
  to: string;
  drill: AnalyticsDrill;
};

export type CategoryOverviewRow = {
  field: FailureCategoryField;
  shortLabel: string;
  label: string;
  count: number;
  percent: number;
  rank: number;
  trust: AnalyticsTrust;
  trustNote: string;
  momChange: number | null;
  momLabel: string;
};

export type CategoryInvestigation = {
  field: FailureCategoryField;
  shortLabel: string;
  label: string;
  totalIssues: number;
  percentOfScoped: number;
  vehiclesAffected: number;
  imeisAffected: number;
  jordanCount: number;
  jordanRate: number;
  replacementLinked: number;
  replacementRate: number;
  replacementNew: number;
  replacementUsed: number;
  chronicPairCount: number;
  summaryText: string;
  trendInsufficient: boolean;
  momChange: number | null;
  momLabel: string;
  topVehicles: RankedEntity[];
  topImeis: RankedEntity[];
  phrases: PhraseRank[];
  monthlyTrend: MonthTrendPoint[];
  concentration: {
    top5VehicleShare: number;
    top10VehicleShare: number;
    top5ImeiShare: number;
    top10ImeiShare: number;
  };
  drills: {
    allIssues: AnalyticsDrill;
    vehicles: AnalyticsDrill;
    imeis: AnalyticsDrill;
    jordan: AnalyticsDrill;
    replacements: AnalyticsDrill;
    replacementNew: AnalyticsDrill;
    replacementUsed: AnalyticsDrill;
    chronicPairs: AnalyticsDrill;
    top5Vehicles: AnalyticsDrill;
    top10Vehicles: AnalyticsDrill;
    top10Imeis: AnalyticsDrill;
  };
};

export type InvestigationMetrics = {
  generatedAt: string;
  scannedIssues: number;
  truncated: boolean;
  baseFilters: IssueQueryFilters;
  overview: CategoryOverviewRow[];
  categories: Record<FailureCategoryField, CategoryInvestigation>;
};

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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

function shareOfTop(ranked: { count: number }[], n: number, total: number): number {
  if (total <= 0) return 0;
  const sum = ranked.slice(0, n).reduce((acc, row) => acc + row.count, 0);
  return Math.round((sum / total) * 1000) / 10;
}

function phraseRanks(
  issues: Issue[],
  field: FailureCategoryField,
  shortLabel: string,
  baseFilters: IssueQueryFilters,
  breadcrumb: string[],
): PhraseRank[] {
  const map = new Map<string, number>();
  for (const issue of issues) {
    const raw = issue[field];
    if (typeof raw !== "string" || !raw.trim()) continue;
    const phrase = raw.trim();
    map.set(phrase, (map.get(phrase) ?? 0) + 1);
  }
  const total = issues.length;
  let running = 0;
  return [...map.entries()]
    .map(([phrase, count]) => ({ phrase, count }))
    .sort((a, b) => b.count - a.count || a.phrase.localeCompare(b.phrase))
    .map((row) => {
      running += row.count;
      const percent = total === 0 ? 0 : Math.round((row.count / total) * 1000) / 10;
      const cumulativePercent = total === 0 ? 0 : Math.round((running / total) * 1000) / 10;
      const filters: IssueQueryFilters = { ...baseFilters };
      if (field === "pmmIssue") filters.pmmIssue = row.phrase;
      else if (field === "motherboardIssue") filters.motherboardIssue = row.phrase;
      else if (field === "ssdIssue") filters.ssdIssue = row.phrase;
      else filters.otherIssue = row.phrase;
      return {
        ...row,
        percent,
        cumulativePercent,
        drill: drill(
          `${shortLabel} phrase: ${row.phrase}`,
          [...breadcrumb, "Failure phrase", row.phrase],
          filters,
          {
            requireExactField: field,
            requireExactValue: row.phrase,
            trust: "caveat",
            trustNote:
              "Exact trimmed phrase match (not contains). Synonyms are not merged.",
          },
        ),
      };
    });
}

function buildCategoryInvestigation(
  allScoped: Issue[],
  field: FailureCategoryField,
  baseFilters: IssueQueryFilters,
  now: Date,
): CategoryInvestigation {
  const def = FAILURE_CATEGORY_DEFS.find((d) => d.field === field)!;
  const categoryIssues = allScoped.filter((i) => fieldHasValue(i, field));
  const totalIssues = categoryIssues.length;
  const scopedTotal = allScoped.length;
  const percentOfScoped =
    scopedTotal === 0 ? 0 : Math.round((totalIssues / scopedTotal) * 1000) / 10;

  const vehicleRanks = countByKey(
    categoryIssues,
    (i) => (i.vehicleNumber ?? "").trim() || NO_VEHICLE_LABEL,
  );
  const imeiRanks = countByKey(
    categoryIssues,
    (i) => (i.deviceImei ?? "").trim() || NO_IMEI_LABEL,
  );

  const jordanCount = categoryIssues.filter((i) => i.jordanReported).length;
  const jordanRate = totalIssues === 0 ? 0 : Math.round((jordanCount / totalIssues) * 1000) / 10;
  const replacementLinked = categoryIssues.filter(issueHasAnyReplacement).length;
  const replacementRate =
    totalIssues === 0 ? 0 : Math.round((replacementLinked / totalIssues) * 1000) / 10;

  const replacementNew = categoryIssues.filter((i) => {
    if (field === "ssdIssue") return isReplacementActive(i.ssd) && i.ssd === "NEW";
    if (field === "motherboardIssue") return isReplacementActive(i.motherboard) && i.motherboard === "NEW";
    if (field === "pmmIssue") return i.pmmReplaced === true;
    return issueHasAnyReplacement(i) && (i.ssd === "NEW" || i.motherboard === "NEW");
  }).length;

  const replacementUsed = categoryIssues.filter((i) => {
    if (field === "ssdIssue") return i.ssd === "USED";
    if (field === "motherboardIssue") return i.motherboard === "USED";
    if (field === "pmmIssue") return false;
    return i.ssd === "USED" || i.motherboard === "USED";
  }).length;

  const chronicPairs = buildPairRows(categoryIssues, 4);
  const breadcrumb = ["Analytics", "Investigation", def.shortLabel];
  const months = calendarMonthBounds(now);
  const thisMonth = countInCreatedRange(categoryIssues, months.thisFrom, months.thisTo);
  const prevMonth = countInCreatedRange(categoryIssues, months.prevFrom, months.prevTo);
  const momChange =
    prevMonth === 0
      ? null
      : Math.round(((thisMonth - prevMonth) / prevMonth) * 1000) / 10;

  const monthKeys = lastTwelveMonthKeys(now);
  const monthCounts = new Map<string, number>();
  for (const issue of categoryIssues) {
    if (!issue.createdAt) continue;
    const key = monthKey(issue.createdAt);
    if (!key) continue;
    monthCounts.set(key, (monthCounts.get(key) ?? 0) + 1);
  }
  const monthsWithData = monthKeys.filter((k) => (monthCounts.get(k) ?? 0) > 0).length;
  const trendInsufficient = totalIssues < 5 || monthsWithData < 2;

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
        `${def.shortLabel} — ${bounds.label}`,
        [...breadcrumb, "Trend", bounds.label],
        { ...baseFilters, createdFrom: bounds.from, createdTo: bounds.to },
        {
          requireNonEmpty: field,
          trust: "trusted",
        },
      ),
    };
  });

  const phrases = phraseRanks(categoryIssues, field, def.shortLabel, baseFilters, breadcrumb);

  const topVehicles: RankedEntity[] = vehicleRanks.slice(0, 15).map((row) => {
    const { filters, extra } = withEntityFilters(baseFilters, row.label);
    return {
      key: row.key,
      label: row.label,
      count: row.count,
      percent: totalIssues === 0 ? 0 : Math.round((row.count / totalIssues) * 1000) / 10,
      drill: drill(
        `${def.shortLabel} — Vehicle ${row.label}`,
        [...breadcrumb, "Vehicle", row.label],
        filters,
        { ...extra, requireNonEmpty: field, trust: "trusted" },
      ),
    };
  });

  const topImeis: RankedEntity[] = imeiRanks.slice(0, 15).map((row) => {
    const { filters, extra } = withEntityFilters(baseFilters, undefined, row.label);
    return {
      key: row.key,
      label: row.label,
      count: row.count,
      percent: totalIssues === 0 ? 0 : Math.round((row.count / totalIssues) * 1000) / 10,
      drill: drill(
        `${def.shortLabel} — IMEI ${row.label}`,
        [...breadcrumb, "IMEI", row.label],
        filters,
        { ...extra, requireNonEmpty: field, trust: "trusted" },
      ),
    };
  });

  const top5VehicleShare = shareOfTop(vehicleRanks, 5, totalIssues);
  const top10VehicleShare = shareOfTop(vehicleRanks, 10, totalIssues);
  const top5ImeiShare = shareOfTop(imeiRanks, 5, totalIssues);
  const top10ImeiShare = shareOfTop(imeiRanks, 10, totalIssues);

  const top10VehicleLabels = vehicleRanks
    .slice(0, 10)
    .map((r) => r.label)
    .filter((l) => l !== "(no vehicle)");
  const top5VehicleLabels = vehicleRanks
    .slice(0, 5)
    .map((r) => r.label)
    .filter((l) => l !== "(no vehicle)");
  const top10ImeiLabels = imeiRanks
    .slice(0, 10)
    .map((r) => r.label)
    .filter((l) => l !== "(no IMEI)");

  const momLabel = `${months.labelThis}: ${thisMonth} vs ${months.labelPrev}: ${prevMonth}`;

  const summaryText =
    totalIssues === 0
      ? `No ${def.shortLabel} issues among the selected issues.`
      : `${def.shortLabel}-related issues account for ${percentOfScoped}% of recorded issues among the selected issues (${totalIssues} of ${scopedTotal}). Top 10 vehicles contribute ${top10VehicleShare}% of ${def.shortLabel} issues. ${jordanCount} ${def.shortLabel} issues were reported to Jordan. ${chronicPairs.length} vehicle/IMEI pairs fall into the chronic-pair definition (4 or more visits).`;

  const replacementPartFilter =
    field === "ssdIssue"
      ? ({ ssd: "NEW" as const } satisfies IssueQueryFilters)
      : field === "motherboardIssue"
        ? ({ motherboard: "NEW" as const } satisfies IssueQueryFilters)
        : field === "pmmIssue"
          ? ({ pmmReplaced: true } satisfies IssueQueryFilters)
          : {};

  const replacementUsedFilter =
    field === "ssdIssue"
      ? ({ ssd: "USED" as const } satisfies IssueQueryFilters)
      : field === "motherboardIssue"
        ? ({ motherboard: "USED" as const } satisfies IssueQueryFilters)
        : {};

  const replacementNewExtra: Partial<AnalyticsDrill> =
    field === "otherIssue"
      ? {
          requireReplacementNew: true,
          requireAnyReplacement: true,
          trust: "caveat",
          trustNote:
            "New SSD, new motherboard or PMM replaced, as recorded on the visit.",
        }
      : {
          trust: "caveat",
          trustNote: "As recorded on the visit. For PMM this means PMM replaced.",
        };

  const replacementUsedExtra: Partial<AnalyticsDrill> =
    field === "otherIssue" || field === "pmmIssue"
      ? {
          requireReplacementUsed: true,
          trust: "caveat",
          trustNote:
            field === "pmmIssue"
              ? "A PMM is only recorded as replaced or not, so used is always empty."
              : "Used SSD or used motherboard, as recorded on the visit.",
        }
      : {
          trust: "caveat",
          trustNote: "As recorded on the visit.",
        };

  return {
    field,
    shortLabel: def.shortLabel,
    label: def.label,
    totalIssues,
    percentOfScoped,
    vehiclesAffected: vehicleRanks.length,
    imeisAffected: imeiRanks.length,
    jordanCount,
    jordanRate,
    replacementLinked,
    replacementRate,
    replacementNew,
    replacementUsed,
    chronicPairCount: chronicPairs.length,
    summaryText,
    trendInsufficient,
    momChange,
    momLabel,
    topVehicles,
    topImeis,
    phrases,
    monthlyTrend,
    concentration: {
      top5VehicleShare,
      top10VehicleShare,
      top5ImeiShare,
      top10ImeiShare,
    },
    drills: {
      allIssues: drill(def.label, breadcrumb, baseFilters, {
        requireNonEmpty: field,
        trust: "trusted",
        trustNote: "Issues with a non-empty value in this component field.",
      }),
      vehicles: drill(`${def.shortLabel} — all affected vehicles' issues`, [...breadcrumb, "Vehicles"], baseFilters, {
        requireNonEmpty: field,
      }),
      imeis: drill(`${def.shortLabel} — all affected IMEIs' issues`, [...breadcrumb, "IMEIs"], baseFilters, {
        requireNonEmpty: field,
      }),
      jordan: drill(`${def.shortLabel} — Jordan reported`, [...breadcrumb, "Jordan"], {
        ...baseFilters,
        jordanReported: true,
      }, {
        requireNonEmpty: field,
        trust: "trusted",
      }),
      replacements: drill(
        `${def.shortLabel} — replacement-linked`,
        [...breadcrumb, "Replacements"],
        baseFilters,
        {
          requireNonEmpty: field,
          requireAnyReplacement: true,
          trust: "caveat",
          trustNote:
            "Counts replacements recorded on the visit itself. Older visits with unknown readings are not counted, and a replacement does not prove the fault was solved.",
        },
      ),
      replacementNew: drill(
        `${def.shortLabel} — NEW replacement`,
        [...breadcrumb, "Replacements", "NEW"],
        { ...baseFilters, ...replacementPartFilter },
        {
          requireNonEmpty: field,
          ...replacementNewExtra,
        },
      ),
      replacementUsed: drill(
        `${def.shortLabel} — USED replacement`,
        [...breadcrumb, "Replacements", "USED"],
        { ...baseFilters, ...replacementUsedFilter },
        {
          requireNonEmpty: field,
          ...replacementUsedExtra,
        },
      ),
      chronicPairs: drill(
        `${def.shortLabel} — chronic pairs (repeat ≥ 4)`,
        [...breadcrumb, "Chronic pairs"],
        baseFilters,
        {
          requireNonEmpty: field,
          view: "pairs",
          pairMinRepeat: 4,
          trust: "trusted",
          trustNote:
            "High-issue vehicle/IMEI pairs (4 or more visits) among issues in this category — not repeats of the same fault.",
        },
      ),
      top5Vehicles: drill(
        `${def.shortLabel} — top 5 vehicles`,
        [...breadcrumb, "Concentration", "Top 5 vehicles"],
        {
          ...baseFilters,
          vehicleNumber: top5VehicleLabels.length === 1 ? top5VehicleLabels[0] : top5VehicleLabels,
        },
        { requireNonEmpty: field, trust: "trusted" },
      ),
      top10Vehicles: drill(
        `${def.shortLabel} — top 10 vehicles`,
        [...breadcrumb, "Concentration", "Top 10 vehicles"],
        {
          ...baseFilters,
          vehicleNumber: top10VehicleLabels.length === 1 ? top10VehicleLabels[0] : top10VehicleLabels,
        },
        { requireNonEmpty: field, trust: "trusted" },
      ),
      top10Imeis: drill(
        `${def.shortLabel} — top 10 IMEIs`,
        [...breadcrumb, "Concentration", "Top 10 IMEIs"],
        {
          ...baseFilters,
          deviceImei: top10ImeiLabels.length === 1 ? top10ImeiLabels[0] : top10ImeiLabels,
        },
        { requireNonEmpty: field, trust: "trusted" },
      ),
    },
  };
}

/** Pure aggregation for Investigation Workspace (no DB). */
export function computeInvestigationMetrics(
  issues: Issue[],
  baseFilters: IssueQueryFilters,
  truncated: boolean,
  now = new Date(),
): InvestigationMetrics {
  const months = calendarMonthBounds(now);
  const overview: CategoryOverviewRow[] = FAILURE_CATEGORY_DEFS.map((def) => {
    const count = issues.filter((i) => fieldHasValue(i, def.field)).length;
    const thisMonth = countInCreatedRange(
      issues.filter((i) => fieldHasValue(i, def.field)),
      months.thisFrom,
      months.thisTo,
    );
    const prevMonth = countInCreatedRange(
      issues.filter((i) => fieldHasValue(i, def.field)),
      months.prevFrom,
      months.prevTo,
    );
    const momChange =
      prevMonth === 0
        ? null
        : Math.round(((thisMonth - prevMonth) / prevMonth) * 1000) / 10;
    return {
      field: def.field,
      shortLabel: def.shortLabel,
      label: def.label,
      count,
      percent: issues.length === 0 ? 0 : Math.round((count / issues.length) * 1000) / 10,
      rank: 0,
      trust: "trusted" as const,
      trustNote: "Non-empty component field count (free-text; synonyms not merged).",
      momChange,
      momLabel: `${months.labelThis}: ${thisMonth} vs ${months.labelPrev}: ${prevMonth}`,
    };
  })
    .sort((a, b) => b.count - a.count)
    .map((row, idx) => ({ ...row, rank: idx + 1 }));

  const categories = Object.fromEntries(
    FAILURE_CATEGORY_DEFS.map((def) => [
      def.field,
      buildCategoryInvestigation(issues, def.field, baseFilters, now),
    ]),
  ) as Record<FailureCategoryField, CategoryInvestigation>;

  return {
    generatedAt: now.toISOString(),
    scannedIssues: issues.length,
    truncated,
    baseFilters,
    overview,
    categories,
  };
}
