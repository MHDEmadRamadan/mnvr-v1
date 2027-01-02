/**
 * Reliability & Chronic Analytics — pure aggregation over the scoped Issues set.
 * Chronic = vehicle + IMEI pairs with shared 4 or more visits (pair volume, not same-failure).
 */

import type { Issue, IssueQueryFilters } from "@/types/issue";
import type { AnalyticsDrill, AnalyticsPairRow, FailureCategoryField } from "@/types/analytics";
import {
  FAILURE_CATEGORY_DEFS,
  NO_IMEI_LABEL,
  NO_VEHICLE_LABEL,
  buildPairRows,
  fieldHasValue,
  issueHasAnyReplacement,
  pairKey,
  withEntityFilters,
} from "@/lib/analytics/analytics-core";

export const CHRONIC_REPEAT_THRESHOLD = 4;

export type RepeatIntensityBandDef = {
  id: string;
  label: string;
  /** Inclusive bounds on issueCountInScope (filter-scoped intensity). */
  min: number;
  max: number;
};

/** Issue intensity bands for vehicle+IMEI pairs within the current filter scope. */
export const REPEAT_INTENSITY_BANDS: RepeatIntensityBandDef[] = [
  { id: "1", label: "1", min: 1, max: 1 },
  { id: "2-3", label: "2–3", min: 2, max: 3 },
  { id: "4-6", label: "4–6", min: 4, max: 6 },
  { id: "7-9", label: "7–9", min: 7, max: 9 },
  { id: "10+", label: "10+", min: 10, max: Number.POSITIVE_INFINITY },
];

export function bandForScopeCount(count: number): RepeatIntensityBandDef {
  for (const band of REPEAT_INTENSITY_BANDS) {
    if (count >= band.min && count <= band.max) return band;
  }
  return REPEAT_INTENSITY_BANDS[0]!;
}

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

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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

function activeDays(first: string | null, last: string | null): number | null {
  if (!first || !last) return null;
  const a = new Date(first).getTime();
  const b = new Date(last).getTime();
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return null;
  return Math.floor((b - a) / (24 * 60 * 60 * 1000)) + 1;
}

function countByLabel(
  issues: Issue[],
  accessor: (i: Issue) => string,
): { label: string; count: number }[] {
  const map = new Map<string, { label: string; count: number }>();
  for (const issue of issues) {
    const label = accessor(issue);
    const key = label.trim().toLowerCase();
    const existing = map.get(key);
    if (!existing) map.set(key, { label, count: 1 });
    else existing.count += 1;
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export type ReliabilityBandRow = {
  id: string;
  label: string;
  pairCount: number;
  issueCount: number;
  drillPairs: AnalyticsDrill;
  drillIssues: AnalyticsDrill;
};

export type ReliabilityPairRank = {
  rank: number;
  key: string;
  vehicleNumber: string;
  deviceImei: string;
  issueCountInScope: number;
  repeatCount: number;
  bandId: string;
  bandLabel: string;
  pmm: number;
  motherboard: number;
  ssd: number;
  other: number;
  jordan: number;
  replacementLinked: number;
  firstCreatedAt: string | null;
  lastCreatedAt: string | null;
  activeDays: number | null;
  monthlyTrend: {
    key: string;
    label: string;
    count: number;
    from: string;
    to: string;
    drill: AnalyticsDrill;
  }[];
  drills: {
    issues: AnalyticsDrill;
    pmm: AnalyticsDrill;
    motherboard: AnalyticsDrill;
    ssd: AnalyticsDrill;
    other: AnalyticsDrill;
  };
};

export type ReliabilityConcentration = {
  top5Share: number;
  top10Share: number;
  top5Drill: AnalyticsDrill;
  top10Drill: AnalyticsDrill;
  topLabels: string[];
};

export type ReliabilityCategoryChronicRow = {
  field: FailureCategoryField;
  shortLabel: string;
  allIssues: number;
  chronicPairIssues: number;
  chronicShare: number;
  drillAll: AnalyticsDrill;
  drillChronic: AnalyticsDrill;
};

export type ReliabilityMetrics = {
  generatedAt: string;
  scannedIssues: number;
  truncated: boolean;
  baseFilters: IssueQueryFilters;
  empty: boolean;
  summary: {
    totalIssues: number;
    uniquePairs: number;
    chronicPairs: number;
    chronicPairRate: number;
    issuesFromChronicPairs: number;
    chronicIssueShare: number;
    maxRepeatCount: number;
    drills: {
      allIssues: AnalyticsDrill;
      allPairs: AnalyticsDrill;
      chronicPairs: AnalyticsDrill;
      chronicIssues: AnalyticsDrill;
    };
  };
  intensityBands: ReliabilityBandRow[];
  chronicRanking: ReliabilityPairRank[];
  vehicleConcentration: ReliabilityConcentration;
  imeiConcentration: ReliabilityConcentration;
  categoryChronicMatrix: ReliabilityCategoryChronicRow[];
  jordan: {
    chronicIssuesJordan: number;
    chronicPairsWithJordan: number;
    jordanShareAmongChronicIssues: number;
    drillChronicJordanIssues: AnalyticsDrill;
    drillChronicPairsWithJordan: AnalyticsDrill;
  };
  replacement: {
    chronicIssuesLinked: number;
    chronicIssuesNew: number;
    chronicIssuesUsed: number;
    trustNote: string;
    drillLinked: AnalyticsDrill;
  };
  trustNotes: string[];
};

function pairFilters(
  base: IssueQueryFilters,
  vehicleNumber: string,
  deviceImei: string,
): { filters: IssueQueryFilters; extra: Partial<AnalyticsDrill> } {
  return withEntityFilters(base, vehicleNumber, deviceImei);
}

function buildPairRank(
  pair: AnalyticsPairRow,
  pairIssues: Issue[],
  baseFilters: IssueQueryFilters,
  breadcrumbRoot: string[],
  now: Date,
  rank: number,
): ReliabilityPairRank {
  const band = bandForScopeCount(pair.issueCountInScope);
  const { filters, extra: entityExtra } = pairFilters(
    baseFilters,
    pair.vehicleNumber,
    pair.deviceImei,
  );
  const crumb = [...breadcrumbRoot, pair.vehicleNumber, pair.deviceImei];

  const monthKeys = lastTwelveMonthKeys(now);
  const monthCounts = new Map<string, number>();
  for (const issue of pairIssues) {
    if (!issue.createdAt) continue;
    const key = monthKey(issue.createdAt);
    if (!key) continue;
    monthCounts.set(key, (monthCounts.get(key) ?? 0) + 1);
  }

  const monthlyTrend = monthKeys.map((key) => {
    const bounds = monthBoundsFromKey(key);
    const count = monthCounts.get(key) ?? 0;
    return {
      key,
      label: bounds.label,
      count,
      from: bounds.from,
      to: bounds.to,
      drill: drill(
        `${pair.vehicleNumber} / ${pair.deviceImei} — ${bounds.label}`,
        [...crumb, bounds.label],
        {
          ...filters,
          createdFrom: bounds.from,
          createdTo: bounds.to,
        },
        entityExtra,
      ),
    };
  });

  return {
    rank,
    key: pair.key,
    vehicleNumber: pair.vehicleNumber,
    deviceImei: pair.deviceImei,
    issueCountInScope: pair.issueCountInScope,
    repeatCount: pair.repeatCount,
    bandId: band.id,
    bandLabel: band.label,
    pmm: pairIssues.filter((i) => fieldHasValue(i, "pmmIssue")).length,
    motherboard: pairIssues.filter((i) => fieldHasValue(i, "motherboardIssue")).length,
    ssd: pairIssues.filter((i) => fieldHasValue(i, "ssdIssue")).length,
    other: pairIssues.filter((i) => fieldHasValue(i, "otherIssue")).length,
    jordan: pair.jordanCount,
    replacementLinked: pairIssues.filter(issueHasAnyReplacement).length,
    firstCreatedAt: pair.firstCreatedAt,
    lastCreatedAt: pair.lastCreatedAt,
    activeDays: activeDays(pair.firstCreatedAt, pair.lastCreatedAt),
    monthlyTrend,
    drills: {
      issues: drill(`Issues — ${pair.vehicleNumber} / ${pair.deviceImei}`, crumb, filters, {
        ...entityExtra,
        trust: "trusted",
        trustNote: "Issues for this vehicle + IMEI under the current Reliability filters.",
      }),
      pmm: drill(`PMM — ${pair.vehicleNumber}`, [...crumb, "PMM"], filters, {
        ...entityExtra,
        requireNonEmpty: "pmmIssue",
      }),
      motherboard: drill(`Motherboard — ${pair.vehicleNumber}`, [...crumb, "Motherboard"], filters, {
        ...entityExtra,
        requireNonEmpty: "motherboardIssue",
      }),
      ssd: drill(`SSD — ${pair.vehicleNumber}`, [...crumb, "SSD"], filters, {
        ...entityExtra,
        requireNonEmpty: "ssdIssue",
      }),
      other: drill(`Other — ${pair.vehicleNumber}`, [...crumb, "Other"], filters, {
        ...entityExtra,
        requireNonEmpty: "otherIssue",
      }),
    },
  };
}

function concentration(
  issues: Issue[],
  baseFilters: IssueQueryFilters,
  kind: "vehicle" | "imei",
  breadcrumbRoot: string[],
): ReliabilityConcentration {
  const ranked = countByLabel(issues, (i) =>
    kind === "vehicle"
      ? (i.vehicleNumber ?? "").trim() || NO_VEHICLE_LABEL
      : (i.deviceImei ?? "").trim() || NO_IMEI_LABEL,
  );
  const total = issues.length;
  const top5 = ranked.slice(0, 5);
  const top10 = ranked.slice(0, 10);
  const top5Share = pct(
    top5.reduce((n, r) => n + r.count, 0),
    total,
  );
  const top10Share = pct(
    top10.reduce((n, r) => n + r.count, 0),
    total,
  );
  const labels5 = top5
    .map((r) => r.label)
    .filter((l) => l !== NO_VEHICLE_LABEL && l !== NO_IMEI_LABEL);
  const labels10 = top10
    .map((r) => r.label)
    .filter((l) => l !== NO_VEHICLE_LABEL && l !== NO_IMEI_LABEL);
  const filterKey = kind === "vehicle" ? "vehicleNumber" : "deviceImei";
  const emptyOnly =
    (kind === "vehicle" && top5.every((r) => r.label === NO_VEHICLE_LABEL)) ||
    (kind === "imei" && top5.every((r) => r.label === NO_IMEI_LABEL));

  const top5Entity =
    emptyOnly && kind === "vehicle"
      ? withEntityFilters(baseFilters, NO_VEHICLE_LABEL)
      : emptyOnly && kind === "imei"
        ? withEntityFilters(baseFilters, undefined, NO_IMEI_LABEL)
        : {
            filters: {
              ...baseFilters,
              [filterKey]: labels5.length === 1 ? labels5[0] : labels5,
            },
            extra: {} as Partial<AnalyticsDrill>,
          };

  const top10Entity =
    labels10.length === 0 && kind === "vehicle"
      ? withEntityFilters(baseFilters, NO_VEHICLE_LABEL)
      : labels10.length === 0 && kind === "imei"
        ? withEntityFilters(baseFilters, undefined, NO_IMEI_LABEL)
        : {
            filters: {
              ...baseFilters,
              [filterKey]: labels10.length === 1 ? labels10[0] : labels10,
            },
            extra: {} as Partial<AnalyticsDrill>,
          };

  return {
    top5Share,
    top10Share,
    topLabels: top10.map((r) => r.label),
    top5Drill: drill(
      `Top 5 ${kind === "vehicle" ? "vehicles" : "IMEIs"} by issue volume`,
      [...breadcrumbRoot, kind === "vehicle" ? "Vehicles" : "IMEIs", "Top 5"],
      top5Entity.filters,
      {
        ...top5Entity.extra,
        trust: "trusted",
        trustNote:
          "Issue volume concentration — not a failure rate. Blank vehicle/IMEI rows use empty-field matching.",
      },
    ),
    top10Drill: drill(
      `Top 10 ${kind === "vehicle" ? "vehicles" : "IMEIs"} by issue volume`,
      [...breadcrumbRoot, kind === "vehicle" ? "Vehicles" : "IMEIs", "Top 10"],
      top10Entity.filters,
      {
        ...top10Entity.extra,
        trust: "trusted",
        trustNote:
          "Issue volume concentration — not a failure rate. Blank vehicle/IMEI rows use empty-field matching.",
      },
    ),
  };
}

/** Pure aggregation for Reliability & Chronic (no DB). */
export function computeReliabilityMetrics(
  issues: Issue[],
  baseFilters: IssueQueryFilters,
  truncated: boolean,
  now = new Date(),
): ReliabilityMetrics {
  const breadcrumbRoot = ["Analytics", "Reliability"];
  const totalIssues = issues.length;
  const empty = totalIssues === 0;

  const allPairs = buildPairRows(issues, 1);
  const chronicPairs = allPairs.filter((p) => p.repeatCount >= CHRONIC_REPEAT_THRESHOLD);
  const chronicPairKeys = new Set(chronicPairs.map((p) => p.key));

  const issuesFromChronic = issues.filter((i) => {
    const key = pairKey(
      (i.vehicleNumber ?? "").trim() || "(no vehicle)",
      (i.deviceImei ?? "").trim() || "(no IMEI)",
    );
    return chronicPairKeys.has(key);
  });

  let maxRepeatCount = 0;
  for (const p of allPairs) {
    if (p.repeatCount > maxRepeatCount) maxRepeatCount = p.repeatCount;
  }

  const chronicTrust =
    "The repeat count is the number of visits for the same vehicle and device, not repeats of the same fault.";

  const summaryDrills = {
    allIssues: drill("All selected issues", breadcrumbRoot, baseFilters),
    allPairs: drill("All vehicles and devices selected", [...breadcrumbRoot, "Pairs"], baseFilters, {
      view: "pairs",
      pairMinRepeat: 1,
      trust: "trusted",
      trustNote: chronicTrust,
    }),
    chronicPairs: drill("Chronic pairs (4 or more visits)", [...breadcrumbRoot, "Chronic pairs"], baseFilters, {
      view: "pairs",
      pairMinRepeat: CHRONIC_REPEAT_THRESHOLD,
      trust: "trusted",
      trustNote: chronicTrust,
    }),
    chronicIssues: drill(
      "Issues belonging to chronic pairs",
      [...breadcrumbRoot, "Chronic issues"],
      baseFilters,
      {
        repeatCountMin: CHRONIC_REPEAT_THRESHOLD,
        trust: "trusted",
        trustNote: chronicTrust,
      },
    ),
  };

  const intensityBands: ReliabilityBandRow[] = REPEAT_INTENSITY_BANDS.map((band) => {
    const bandPairs = allPairs.filter(
      (p) => p.issueCountInScope >= band.min && p.issueCountInScope <= band.max,
    );
    const issueCount = bandPairs.reduce((n, p) => n + p.issueCountInScope, 0);
    const maxScope = band.max === Number.POSITIVE_INFINITY ? undefined : band.max;
    return {
      id: band.id,
      label: band.label,
      pairCount: bandPairs.length,
      issueCount,
      drillPairs: drill(
        `Pairs with ${band.label} issues in scope`,
        [...breadcrumbRoot, "Intensity", band.label, "Pairs"],
        baseFilters,
        {
          view: "pairs",
          pairMinRepeat: 1,
          pairScopeCountMin: band.min,
          pairScopeCountMax: maxScope,
          trust: "trusted",
          trustNote:
            "Groups count the selected issues only, not the device's whole life.",
        },
      ),
      drillIssues: drill(
        `Issues from pairs with ${band.label} issues in scope`,
        [...breadcrumbRoot, "Intensity", band.label, "Issues"],
        baseFilters,
        {
          // For issue list: open pairs view first is clearer; still provide issues via multi vehicle/imei when small.
          // Prefer pairs drill for large bands; for issues use post-filter via opening pairs then view issues.
          // Practical: filter issues whose pair scope count is in band — requires knowing pair membership.
          // Approximate with opening the pairs drill (user can open issues from each pair).
          view: "pairs",
          pairMinRepeat: 1,
          pairScopeCountMin: band.min,
          pairScopeCountMax: maxScope,
          trust: "trusted",
          trustNote: "Opens pairs in this intensity band. Open a pair to see its issues.",
        },
      ),
    };
  });

  // Index issues by pair for ranking enrichment
  const issuesByPair = new Map<string, Issue[]>();
  for (const issue of issues) {
    const key = pairKey(
      (issue.vehicleNumber ?? "").trim() || "(no vehicle)",
      (issue.deviceImei ?? "").trim() || "(no IMEI)",
    );
    const list = issuesByPair.get(key);
    if (list) list.push(issue);
    else issuesByPair.set(key, [issue]);
  }

  const chronicRanking = chronicPairs.slice(0, 50).map((pair, idx) =>
    buildPairRank(
      pair,
      issuesByPair.get(pair.key) ?? [],
      baseFilters,
      breadcrumbRoot,
      now,
      idx + 1,
    ),
  );

  const vehicleConcentration = concentration(issues, baseFilters, "vehicle", breadcrumbRoot);
  const imeiConcentration = concentration(issues, baseFilters, "imei", breadcrumbRoot);

  const categoryChronicMatrix: ReliabilityCategoryChronicRow[] = FAILURE_CATEGORY_DEFS.map((def) => {
    const allCat = issues.filter((i) => fieldHasValue(i, def.field));
    const chronicCat = issuesFromChronic.filter((i) => fieldHasValue(i, def.field));
    return {
      field: def.field,
      shortLabel: def.shortLabel,
      allIssues: allCat.length,
      chronicPairIssues: chronicCat.length,
      chronicShare: pct(chronicCat.length, allCat.length),
      drillAll: drill(`${def.shortLabel} — all in scope`, [...breadcrumbRoot, def.shortLabel], baseFilters, {
        requireNonEmpty: def.field,
      }),
      drillChronic: drill(
        `${def.shortLabel} — chronic pairs`,
        [...breadcrumbRoot, def.shortLabel, "Chronic"],
        baseFilters,
        {
          requireNonEmpty: def.field,
          repeatCountMin: CHRONIC_REPEAT_THRESHOLD,
          trust: "trusted",
          trustNote: chronicTrust,
        },
      ),
    };
  });

  const chronicIssuesJordan = issuesFromChronic.filter((i) => i.jordanReported).length;
  const chronicPairsWithJordan = chronicPairs.filter((p) => p.jordanCount > 0).length;

  const chronicIssuesLinked = issuesFromChronic.filter(issueHasAnyReplacement).length;
  const chronicIssuesNew = issuesFromChronic.filter(
    (i) => i.ssd === "NEW" || i.motherboard === "NEW",
  ).length;
  const chronicIssuesUsed = issuesFromChronic.filter(
    (i) => i.ssd === "USED" || i.motherboard === "USED",
  ).length;

  return {
    generatedAt: now.toISOString(),
    scannedIssues: totalIssues,
    truncated,
    baseFilters,
    empty,
    summary: {
      totalIssues,
      uniquePairs: allPairs.length,
      chronicPairs: chronicPairs.length,
      chronicPairRate: pct(chronicPairs.length, allPairs.length),
      issuesFromChronicPairs: issuesFromChronic.length,
      chronicIssueShare: pct(issuesFromChronic.length, totalIssues),
      maxRepeatCount,
      drills: summaryDrills,
    },
    intensityBands,
    chronicRanking,
    vehicleConcentration,
    imeiConcentration,
    categoryChronicMatrix,
    jordan: {
      chronicIssuesJordan,
      chronicPairsWithJordan,
      jordanShareAmongChronicIssues: pct(chronicIssuesJordan, issuesFromChronic.length),
      drillChronicJordanIssues: drill(
        "Chronic-pair issues reported to Jordan",
        [...breadcrumbRoot, "Jordan"],
        { ...baseFilters, jordanReported: true },
        {
          repeatCountMin: CHRONIC_REPEAT_THRESHOLD,
          trust: "trusted",
          trustNote: chronicTrust,
        },
      ),
      drillChronicPairsWithJordan: drill(
        "Chronic pairs with a Jordan report",
        [...breadcrumbRoot, "Jordan", "Pairs"],
        baseFilters,
        {
          view: "pairs",
          pairMinRepeat: CHRONIC_REPEAT_THRESHOLD,
          pairRequireJordan: true,
          trust: "trusted",
          trustNote: "Vehicle and device pairs with a Jordan report among the selected issues.",
        },
      ),
    },
    replacement: {
      chronicIssuesLinked,
      chronicIssuesNew,
      chronicIssuesUsed,
      trustNote:
        "Counts replacements recorded on the visit itself. Older visits with unknown readings are not counted, and a replacement does not prove the fault was solved.",
      drillLinked: drill(
        "Chronic-pair issues with a replacement",
        [...breadcrumbRoot, "Replacements"],
        baseFilters,
        {
          repeatCountMin: CHRONIC_REPEAT_THRESHOLD,
          requireAnyReplacement: true,
          trust: "caveat",
          trustNote:
            "Counts replacements recorded on the visit itself. Older visits with unknown readings are not counted, and a replacement does not prove the fault was solved.",
        },
      ),
    },
    trustNotes: [
      chronicTrust,
      "The groups count the selected issues for each vehicle and device.",
      "Vehicle totals and vehicle-and-device pairs count different things. Do not add them together.",
      "Counts replacements recorded on the visit itself. Older visits with unknown readings are not counted, and a replacement does not prove the fault was solved.",
      "The repeat count uses the vehicle each device was on at the time of the visit.",
    ],
  };
}
