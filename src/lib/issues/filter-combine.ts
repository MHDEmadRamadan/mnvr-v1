import type { IssueQueryFilters, TextFilterValue } from "@/types/issue";
import { normalizeTextFilterValues } from "@/lib/issues/filter-rpc";

/**
 * Active filter keys that participate in server-side matching.
 * Empty / unset filters are omitted (they must not restrict results).
 */
export type ActiveIssueFilterClause =
  | { kind: "text"; key: string; values: string[] }
  | { kind: "exact"; key: string; value: string | boolean | number }
  | { kind: "range"; key: string; min?: number | string; max?: number | string }
  | { kind: "globalSearch"; value: string };

const DATE_RANGE_KEY = "createdAt";

function textValues(value: TextFilterValue | undefined): string[] {
  return normalizeTextFilterValues(value);
}

function isDateRangeClause(clause: ActiveIssueFilterClause): boolean {
  return clause.kind === "range" && clause.key === DATE_RANGE_KEY;
}

/**
 * Build active filter clauses implied by IssueQueryFilters.
 * Within a multi-value text clause, values are OR'd (IN / any-match).
 * Across different fields (including global search), combination is AND.
 * Date range is always AND'd as a restrictive bound.
 */
export function buildActiveFilterClauses(filters: IssueQueryFilters): ActiveIssueFilterClause[] {
  const clauses: ActiveIssueFilterClause[] = [];

  const pushText = (key: keyof IssueQueryFilters, value: TextFilterValue | undefined) => {
    const values = textValues(value);
    if (values.length) clauses.push({ kind: "text", key, values });
  };

  if (filters.globalSearch?.trim()) {
    clauses.push({ kind: "globalSearch", value: filters.globalSearch.trim() });
  }

  pushText("issueType", filters.issueType);
  pushText("motherboardIssue", filters.motherboardIssue);
  pushText("pmmIssue", filters.pmmIssue);
  pushText("ssdIssue", filters.ssdIssue);
  pushText("otherIssue", filters.otherIssue);
  pushText("deviceImei", filters.deviceImei);
  pushText("deviceTickets", filters.deviceTickets);
  pushText("vehicleNumber", filters.vehicleNumber);
  pushText("softwareVersion", filters.softwareVersion);
  pushText("pmmSoftware", filters.pmmSoftware);
  pushText("flespiStatus", filters.flespiStatus);
  pushText("screenStatus", filters.screenStatus);
  pushText("dotmatrixStatus", filters.dotmatrixStatus);
  pushText("motherboardType", filters.motherboardType);
  pushText("pmmType", filters.pmmType);
  pushText("ssdType", filters.ssdType);

  if (filters.ssd?.trim()) clauses.push({ kind: "exact", key: "ssd", value: filters.ssd.trim() });
  if (filters.motherboard?.trim()) {
    clauses.push({ kind: "exact", key: "motherboard", value: filters.motherboard.trim() });
  }
  if (filters.sataCable?.trim()) {
    clauses.push({ kind: "exact", key: "sataCable", value: filters.sataCable.trim() });
  }
  if (filters.imeiChanged?.trim()) {
    clauses.push({ kind: "exact", key: "imeiChanged", value: filters.imeiChanged.trim() });
  }
  if (filters.simChanged?.trim()) {
    clauses.push({ kind: "exact", key: "simChanged", value: filters.simChanged.trim() });
  }
  if (filters.createdBy?.trim()) {
    clauses.push({ kind: "exact", key: "createdBy", value: filters.createdBy.trim() });
  }
  if (filters.editedBy?.trim()) {
    clauses.push({ kind: "exact", key: "editedBy", value: filters.editedBy.trim() });
  }

  if (filters.sshStatus !== undefined) {
    clauses.push({ kind: "exact", key: "sshStatus", value: filters.sshStatus });
  }
  if (filters.diskHealth !== undefined) {
    clauses.push({ kind: "exact", key: "diskHealth", value: filters.diskHealth });
  }
  if (filters.deviceChanged === true || filters.deviceChanged === false) {
    clauses.push({ kind: "exact", key: "deviceChanged", value: filters.deviceChanged });
  }
  if (filters.pmmReplaced === true || filters.pmmReplaced === false) {
    clauses.push({ kind: "exact", key: "pmmReplaced", value: filters.pmmReplaced });
  }
  if (filters.jordanReported === true || filters.jordanReported === false) {
    clauses.push({ kind: "exact", key: "jordanReported", value: filters.jordanReported });
  }
  if (filters.visitStatus) clauses.push({ kind: "exact", key: "visitStatus", value: filters.visitStatus });
  pushText("jordanReviewedBy", filters.jordanReviewedBy);

  if (filters.powerOnHoursMin != null || filters.powerOnHoursMax != null) {
    clauses.push({
      kind: "range",
      key: "powerOnHours",
      min: filters.powerOnHoursMin,
      max: filters.powerOnHoursMax,
    });
  }
  if (filters.powerCyclesMin != null || filters.powerCyclesMax != null) {
    clauses.push({
      kind: "range",
      key: "powerCycles",
      min: filters.powerCyclesMin,
      max: filters.powerCyclesMax,
    });
  }
  if (filters.powerOffCountMin != null || filters.powerOffCountMax != null) {
    clauses.push({
      kind: "range",
      key: "powerOffCount",
      min: filters.powerOffCountMin,
      max: filters.powerOffCountMax,
    });
  }
  if (filters.lifetimeMin != null || filters.lifetimeMax != null) {
    clauses.push({
      kind: "range",
      key: "lifetime",
      min: filters.lifetimeMin,
      max: filters.lifetimeMax,
    });
  }

  if (filters.createdFrom?.trim() || filters.createdTo?.trim()) {
    clauses.push({
      kind: "range",
      key: DATE_RANGE_KEY,
      min: filters.createdFrom?.trim() || undefined,
      max: filters.createdTo?.trim() || undefined,
    });
  }

  return clauses;
}

/** Non-date field / search clauses (AND'd with each other and with the date range). */
export function buildOrFilterGroupClauses(filters: IssueQueryFilters): ActiveIssueFilterClause[] {
  return buildActiveFilterClauses(filters).filter((clause) => !isDateRangeClause(clause));
}

/** Date range clause (AND restriction). */
export function buildDateFilterClause(filters: IssueQueryFilters): ActiveIssueFilterClause | null {
  return buildActiveFilterClauses(filters).find(isDateRangeClause) ?? null;
}

function formatClause(c: ActiveIssueFilterClause): string {
  if (c.kind === "text") {
    return c.values.length === 1
      ? `${c.key}=${c.values[0]}`
      : `(${c.values.map((v) => `${c.key}=${v}`).join(" OR ")})`;
  }
  if (c.kind === "exact") return `${c.key}=${String(c.value)}`;
  if (c.kind === "globalSearch") return `globalSearch=${c.value}`;
  const parts = [
    c.min != null ? `${c.key}>=${c.min}` : null,
    c.max != null ? `${c.key}<=${c.max}` : null,
  ].filter(Boolean);
  return `(${parts.join(" AND ")})`;
}

function clauseSortKey(c: ActiveIssueFilterClause): string {
  if (c.kind === "globalSearch") return "globalSearch";
  return c.key;
}

function formatAndGroup(clauses: ActiveIssueFilterClause[]): string {
  if (clauses.length === 0) return "";
  const ordered = [...clauses].sort((a, b) => clauseSortKey(a).localeCompare(clauseSortKey(b)));
  if (ordered.length === 1) return formatClause(ordered[0]!);
  return ordered.map(formatClause).join(" AND ");
}

/** Human-readable expression: field1 AND field2 AND globalSearch AND (date range). */
export function describeActiveFilterExpression(filters: IssueQueryFilters): string {
  const fieldClauses = buildOrFilterGroupClauses(filters);
  const dateClause = buildDateFilterClause(filters);
  const parts: string[] = [];

  if (fieldClauses.length > 0) parts.push(formatAndGroup(fieldClauses));
  if (dateClause) parts.push(formatClause(dateClause));

  if (parts.length === 0) return "(no active filters)";
  return parts.join(" AND ");
}
