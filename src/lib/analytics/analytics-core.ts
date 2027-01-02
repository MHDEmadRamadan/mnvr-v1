import type { Issue, IssueQueryFilters } from "@/types/issue";
import type {
  AnalyticsDrill,
  AnalyticsPairRow,
  FailureCategoryField,
} from "@/types/analytics";
import { isReplacementActive } from "@/types/replacements";
import { hasReplacementChange } from "@/lib/replacements-value-mapper";
import { computeTotalPages } from "@/lib/issues/pipeline";

export const FAILURE_CATEGORY_DEFS: {
  field: FailureCategoryField;
  label: string;
  shortLabel: string;
}[] = [
  { field: "pmmIssue", label: "PMM issues", shortLabel: "PMM" },
  { field: "motherboardIssue", label: "Motherboard issues", shortLabel: "Motherboard" },
  { field: "ssdIssue", label: "SSD issues", shortLabel: "SSD" },
  { field: "otherIssue", label: "Other issues", shortLabel: "Other" },
];

export function fieldHasValue(issue: Issue, field: FailureCategoryField): boolean {
  const raw = issue[field];
  return typeof raw === "string" && raw.trim().length > 0;
}

export function issueHasAnyReplacement(issue: Issue): boolean {
  return (
    isReplacementActive(issue.ssd) ||
    isReplacementActive(issue.motherboard) ||
    isReplacementActive(issue.sataCable) ||
    issue.pmmReplaced === true ||
    issue.deviceChanged === true ||
    hasReplacementChange(issue.imeiChanged) ||
    hasReplacementChange(issue.simChanged)
  );
}

export function pairKey(vehicleNumber: string, deviceImei: string): string {
  return `${vehicleNumber.trim().toLowerCase()}::${deviceImei.trim().toLowerCase()}`;
}

/** Placeholders used when vehicle/IMEI is blank in Analytics rankings. */
export const NO_VEHICLE_LABEL = "(no vehicle)";
export const NO_IMEI_LABEL = "(no IMEI)";

/** Build chronic / high-issue pairs from issue rows (repeat_count = pair volume). */
export function buildPairRows(
  issues: Issue[],
  pairMinRepeat = 1,
): AnalyticsPairRow[] {
  const map = new Map<
    string,
    {
      vehicleNumber: string;
      deviceImei: string;
      repeatCount: number;
      issueCountInScope: number;
      jordanCount: number;
      firstCreatedAt: string | null;
      lastCreatedAt: string | null;
    }
  >();

  for (const issue of issues) {
    const vehicleNumber = (issue.vehicleNumber ?? "").trim() || NO_VEHICLE_LABEL;
    const deviceImei = (issue.deviceImei ?? "").trim() || NO_IMEI_LABEL;
    const key = pairKey(vehicleNumber, deviceImei);
    const existing = map.get(key);
    const createdAt = issue.createdAt ?? null;
    if (!existing) {
      map.set(key, {
        vehicleNumber,
        deviceImei,
        repeatCount: issue.repeatCount ?? 1,
        issueCountInScope: 1,
        jordanCount: issue.jordanReported ? 1 : 0,
        firstCreatedAt: createdAt,
        lastCreatedAt: createdAt,
      });
      continue;
    }
    existing.issueCountInScope += 1;
    existing.repeatCount = Math.max(existing.repeatCount, issue.repeatCount ?? 1);
    if (issue.jordanReported) existing.jordanCount += 1;
    if (createdAt) {
      if (!existing.firstCreatedAt || createdAt < existing.firstCreatedAt) {
        existing.firstCreatedAt = createdAt;
      }
      if (!existing.lastCreatedAt || createdAt > existing.lastCreatedAt) {
        existing.lastCreatedAt = createdAt;
      }
    }
  }

  return [...map.entries()]
    .map(([key, row]) => ({ key, ...row }))
    .filter((row) => row.repeatCount >= pairMinRepeat)
    .sort((a, b) => b.repeatCount - a.repeatCount || b.issueCountInScope - a.issueCountInScope);
}

/** Exact `issues.created_by` UUID scope (AND with other filters). */
export function scopeIssuesByCreatedById(
  issues: Issue[],
  createdById?: string | null,
): Issue[] {
  const id = createdById?.trim();
  if (!id) return issues;
  return issues.filter((issue) => (issue.createdById ?? "").trim() === id);
}

export function filterIssuesForDrill(issues: Issue[], drill: AnalyticsDrill): Issue[] {
  let rows = scopeIssuesByCreatedById(issues, drill.filters.createdById);
  if (drill.requireNonEmpty) {
    const field = drill.requireNonEmpty;
    rows = rows.filter((issue) => fieldHasValue(issue, field));
  }
  if (drill.requireAnyReplacement) {
    rows = rows.filter(issueHasAnyReplacement);
  }
  if (drill.requireJordanHasNote) {
    rows = rows.filter(
      (issue) => issue.jordanReported && Boolean(issue.jordanReportNote?.trim()),
    );
  }
  if (drill.requireJordanNamedHandler) {
    rows = rows.filter(
      (issue) => issue.jordanReported && Boolean(issue.jordanReviewedBy?.trim()),
    );
  }
  if (drill.requireEmptyVehicle) {
    rows = rows.filter((issue) => !(issue.vehicleNumber ?? "").trim());
  }
  if (drill.requireEmptyImei) {
    rows = rows.filter((issue) => !(issue.deviceImei ?? "").trim());
  }
  if (drill.requireReplacementNew) {
    rows = rows.filter(
      (issue) =>
        issue.ssd === "NEW" || issue.motherboard === "NEW" || issue.pmmReplaced === true,
    );
  }
  if (drill.requireReplacementUsed) {
    rows = rows.filter((issue) => issue.ssd === "USED" || issue.motherboard === "USED");
  }
  if (drill.requireEmptyCreatedBy) {
    rows = rows.filter((issue) => !(issue.createdById ?? "").trim());
  }
  if (drill.requireCreatedById) {
    const id = drill.requireCreatedById.trim();
    rows = rows.filter((issue) => (issue.createdById ?? "").trim() === id);
  }
  if (drill.requireExactField && drill.requireExactValue != null) {
    const field = drill.requireExactField;
    const expected = drill.requireExactValue.trim();
    rows = rows.filter((issue) => {
      const raw = issue[field];
      return typeof raw === "string" && raw.trim() === expected;
    });
  }
  if (drill.repeatCountMin != null || drill.repeatCountMax != null) {
    const min = drill.repeatCountMin ?? Number.NEGATIVE_INFINITY;
    const max = drill.repeatCountMax ?? Number.POSITIVE_INFINITY;
    rows = rows.filter((issue) => {
      const n = issue.repeatCount ?? 0;
      return n >= min && n <= max;
    });
  }
  return rows;
}

/** Filter pair rows by repeat_count and/or in-scope issue count bands. */
export function filterPairRowsForDrill(
  pairs: AnalyticsPairRow[],
  drill: AnalyticsDrill,
): AnalyticsPairRow[] {
  let rows = pairs;
  const minRepeat = drill.pairMinRepeat ?? 1;
  rows = rows.filter((p) => p.repeatCount >= minRepeat);
  if (drill.pairMaxRepeat != null) {
    rows = rows.filter((p) => p.repeatCount <= drill.pairMaxRepeat!);
  }
  if (drill.pairScopeCountMin != null) {
    rows = rows.filter((p) => p.issueCountInScope >= drill.pairScopeCountMin!);
  }
  if (drill.pairScopeCountMax != null) {
    rows = rows.filter((p) => p.issueCountInScope <= drill.pairScopeCountMax!);
  }
  if (drill.pairRequireJordan) {
    rows = rows.filter((p) => p.jordanCount > 0);
  }
  return rows;
}

/**
 * Apply vehicle/IMEI entity selection onto filters + post-filters.
 * Never leaves vehicle/IMEI unrestricted when the entity is a blank placeholder.
 */
export function withEntityFilters(
  base: IssueQueryFilters,
  vehicleNumber?: string,
  deviceImei?: string,
): { filters: IssueQueryFilters; extra: Partial<AnalyticsDrill> } {
  const filters: IssueQueryFilters = { ...base };
  const extra: Partial<AnalyticsDrill> = {};

  if (vehicleNumber === NO_VEHICLE_LABEL) {
    delete filters.vehicleNumber;
    extra.requireEmptyVehicle = true;
  } else if (vehicleNumber != null && vehicleNumber !== "") {
    filters.vehicleNumber = vehicleNumber;
  }

  if (deviceImei === NO_IMEI_LABEL) {
    delete filters.deviceImei;
    extra.requireEmptyImei = true;
  } else if (deviceImei != null && deviceImei !== "") {
    filters.deviceImei = deviceImei;
  }

  return { filters, extra };
}

/** Copy post-RPC drill constraints when refining a drill (e.g. pairs → issues). */
export function inheritDrillPostFilters(source: AnalyticsDrill): Partial<AnalyticsDrill> {
  return {
    requireNonEmpty: source.requireNonEmpty,
    requireAnyReplacement: source.requireAnyReplacement,
    requireJordanHasNote: source.requireJordanHasNote,
    requireJordanNamedHandler: source.requireJordanNamedHandler,
    requireEmptyVehicle: source.requireEmptyVehicle,
    requireEmptyImei: source.requireEmptyImei,
    requireReplacementNew: source.requireReplacementNew,
    requireReplacementUsed: source.requireReplacementUsed,
    requireCreatedById: source.requireCreatedById,
    requireEmptyCreatedBy: source.requireEmptyCreatedBy,
    requireExactField: source.requireExactField,
    requireExactValue: source.requireExactValue,
    repeatCountMin: source.repeatCountMin,
    repeatCountMax: source.repeatCountMax,
    trust: source.trust,
    trustNote: source.trustNote,
  };
}

/** Whether a drill needs in-memory post-filtering after the Issues RPC. */
export function drillNeedsPostFilter(drill: AnalyticsDrill): boolean {
  return (
    Boolean(drill.requireNonEmpty) ||
    Boolean(drill.requireAnyReplacement) ||
    Boolean(drill.requireJordanHasNote) ||
    Boolean(drill.requireJordanNamedHandler) ||
    Boolean(drill.requireEmptyVehicle) ||
    Boolean(drill.requireEmptyImei) ||
    Boolean(drill.requireReplacementNew) ||
    Boolean(drill.requireReplacementUsed) ||
    Boolean(drill.requireCreatedById) ||
    Boolean(drill.requireEmptyCreatedBy) ||
    Boolean(drill.filters.createdById?.trim()) ||
    Boolean(drill.requireExactField && drill.requireExactValue != null) ||
    drill.repeatCountMin != null ||
    drill.repeatCountMax != null ||
    drill.view === "pairs"
  );
}

export function paginateItems<T>(
  items: T[],
  page: number,
  pageSize: number,
): { items: T[]; total: number; page: number; pageSize: number; totalPages: number } {
  const total = items.length;
  const totalPages = computeTotalPages(total, pageSize);
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
}

/** Calendar month bounds in UTC ISO for MoM KPIs. */
export function calendarMonthBounds(reference = new Date()): {
  thisFrom: string;
  thisTo: string;
  prevFrom: string;
  prevTo: string;
  labelThis: string;
  labelPrev: string;
} {
  const y = reference.getUTCFullYear();
  const m = reference.getUTCMonth();
  const thisFrom = new Date(Date.UTC(y, m, 1, 0, 0, 0, 0)).toISOString();
  const thisTo = new Date(Date.UTC(y, m + 1, 0, 23, 59, 59, 999)).toISOString();
  const prevFrom = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0)).toISOString();
  const prevTo = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999)).toISOString();
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return {
    thisFrom,
    thisTo,
    prevFrom,
    prevTo,
    labelThis: `${monthNames[m]} ${y}`,
    labelPrev: `${monthNames[(m + 11) % 12]} ${m === 0 ? y - 1 : y}`,
  };
}

export function countInCreatedRange(issues: Issue[], from: string, to: string): number {
  return issues.filter((i) => {
    const t = i.createdAt;
    if (!t) return false;
    return t >= from && t <= to;
  }).length;
}

export function topFailurePhrase(issues: Issue[]): { label: string; count: number } | null {
  const map = new Map<string, number>();
  for (const issue of issues) {
    for (const def of FAILURE_CATEGORY_DEFS) {
      const value = issue[def.field];
      if (typeof value !== "string" || !value.trim()) continue;
      const key = `${def.shortLabel}: ${value.trim()}`;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
  }
  let best: { label: string; count: number } | null = null;
  for (const [label, count] of map) {
    if (!best || count > best.count) best = { label, count };
  }
  return best;
}

export function mergeDrillFilters(
  base: IssueQueryFilters,
  patch: IssueQueryFilters,
): IssueQueryFilters {
  return { ...base, ...patch };
}

export function serializeDrill(drill: AnalyticsDrill): string {
  return encodeURIComponent(JSON.stringify(drill));
}

export function parseDrill(raw: string | null): AnalyticsDrill | null {
  if (!raw) return null;
  try {
    const decoded = raw.includes("%") ? decodeURIComponent(raw) : raw;
    const parsed = JSON.parse(decoded) as AnalyticsDrill;
    if (!parsed || typeof parsed.title !== "string" || !parsed.filters) return null;
    return parsed;
  } catch {
    try {
      const parsed = JSON.parse(raw) as AnalyticsDrill;
      if (!parsed || typeof parsed.title !== "string" || !parsed.filters) return null;
      return parsed;
    } catch {
      return null;
    }
  }
}
