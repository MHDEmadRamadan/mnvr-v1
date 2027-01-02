import { visitStatusLabel } from "@/lib/issues/lifecycle";
import type { IssueQueryFilters } from "@/types/issue";

export function serializeAnalyticsFilters(filters: IssueQueryFilters): string {
  return JSON.stringify(filters);
}

export function parseAnalyticsFilters(raw: string | null): IssueQueryFilters {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as IssueQueryFilters;
    if (!parsed || typeof parsed !== "object") return {};
    const createdById = typeof parsed.createdById === "string" ? parsed.createdById.trim() : "";
    if (createdById) parsed.createdById = createdById;
    else delete parsed.createdById;
    return parsed;
  } catch {
    return {};
  }
}

function formatFilterValues(value: string | string[] | undefined): string | null {
  if (value == null) return null;
  if (Array.isArray(value)) {
    const cleaned = value.map((v) => v.trim()).filter(Boolean);
    return cleaned.length ? cleaned.join(", ") : null;
  }
  const trimmed = value.trim();
  return trimmed || null;
}

/** Human-readable lines for Analytics print/export headers from IssueQueryFilters. */
export function describeIssueQueryFilters(filters: IssueQueryFilters): string[] {
  const lines: string[] = [];

  if (filters.createdFrom || filters.createdTo) {
    const from = filters.createdFrom ? filters.createdFrom.slice(0, 10) : "…";
    const to = filters.createdTo ? filters.createdTo.slice(0, 10) : "…";
    lines.push(`Date: ${from} → ${to}`);
  } else {
    lines.push("Date: All time");
  }

  const vehicle = formatFilterValues(filters.vehicleNumber);
  if (vehicle) lines.push(`Vehicle: ${vehicle}`);
  const imei = formatFilterValues(filters.deviceImei);
  if (imei) lines.push(`IMEI: ${imei}`);
  const issueType = formatFilterValues(filters.issueType);
  if (issueType) lines.push(`Issue Type: ${issueType}`);
  if (filters.globalSearch?.trim()) {
    lines.push(`Search: ${filters.globalSearch.trim()}`);
  }
  const pmm = formatFilterValues(filters.pmmIssue);
  if (pmm) lines.push(`PMM: ${pmm}`);
  const mb = formatFilterValues(filters.motherboardIssue);
  if (mb) lines.push(`Motherboard: ${mb}`);
  const ssd = formatFilterValues(filters.ssdIssue);
  if (ssd) lines.push(`SSD: ${ssd}`);
  const other = formatFilterValues(filters.otherIssue);
  if (other) lines.push(`Other: ${other}`);
  if (filters.visitStatus) lines.push(`Visit status: ${visitStatusLabel(filters.visitStatus)}`);
  if (filters.jordanReported === true) lines.push("Jordan: Reported");
  if (filters.jordanReported === false) lines.push("Jordan: Not reported");
  const jordanReviewedBy = formatFilterValues(filters.jordanReviewedBy);
  if (jordanReviewedBy) lines.push(`Jordan Reviewed By: ${jordanReviewedBy}`);
  if (filters.createdBy?.trim()) lines.push(`Created By: ${filters.createdBy.trim()}`);
  if (filters.createdById?.trim()) lines.push("One employee");
  if (filters.editedBy?.trim()) lines.push(`Edited By: ${filters.editedBy.trim()}`);
  if (filters.ssd) lines.push(`SSD status: ${filters.ssd}`);
  if (filters.motherboard) lines.push(`MB status: ${filters.motherboard}`);
  if (filters.sataCable) lines.push(`SATA: ${filters.sataCable}`);
  if (filters.deviceChanged === true) lines.push("Device changed: Yes");
  if (filters.pmmReplaced === true) lines.push("PMM replaced: Yes");

  return lines;
}

const ALL_TIME_DATE = /^date:\s*all time$/i;

/**
 * Collapse duplicate print/export filter lines.
 * `describeIssueQueryFilters` always emits a Date line; concatenating page-scope
 * + drill-scope summaries (Jordan) would otherwise repeat "Date: All time".
 * Exact duplicates of any other line are also dropped. A specific date range
 * wins over "Date: All time". Distinct Jordan/category extras are kept.
 */
export function uniqueFilterSummaryLines(lines: readonly string[]): string[] {
  const seen = new Set<string>();
  const others: string[] = [];
  let dateLine: string | null = null;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (/^date:/i.test(line)) {
      if (dateLine == null) {
        dateLine = line;
      } else if (ALL_TIME_DATE.test(line)) {
        /* already have a date line */
      } else if (ALL_TIME_DATE.test(dateLine)) {
        dateLine = line;
      }
      continue;
    }
    if (seen.has(line)) continue;
    seen.add(line);
    others.push(line);
  }

  return dateLine ? [dateLine, ...others] : others;
}

/** Stable React key from filter kind + value (not array index). */
export function filterSummaryLineKey(line: string): string {
  const idx = line.indexOf(":");
  if (idx === -1) return line.trim().toLowerCase();
  const kind = line.slice(0, idx).trim().toLowerCase();
  const value = line.slice(idx + 1).trim().toLowerCase();
  return `${kind}:${value}`;
}
