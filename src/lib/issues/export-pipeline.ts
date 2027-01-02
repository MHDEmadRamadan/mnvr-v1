/**
 * Shared Issues export pipeline (CSV + Excel).
 * Builds a column-aligned table from Issue rows, then serializes to CSV or XLSX.
 * Excel presentation (styles) lives in export-xlsx.ts — same IssueExportTable as CSV.
 */

import type { Issue, ReadingSection } from "@/types/issue";
import type { DataTableColumn } from "@/components/data-table/types";
import { formatReplacementDbValueForDisplay } from "@/lib/replacements-value-mapper";
import { visitStatusLabel } from "@/lib/issues/lifecycle";
import { formatJiraTicketDisplay } from "@/lib/jira-ticket";
import { ISSUE_EXPORT_HEADERS } from "@/lib/issues/export-headers";
import type { IssueExcelMeta } from "@/lib/issues/export-xlsx";

export type { IssueExcelMeta };

export type IssueExportFormat = "csv" | "xlsx";

export type IssueExportScope = "selected" | "filtered";

const INTERNAL_COLUMN_IDS = new Set(["_rowNum"]);

/** Empty cells as blank (Excel-friendly), not em dash. */
export function exportEmpty(): string {
  return "";
}

/** Stable timestamp for filenames / date cells: YYYY-MM-DD HH:mm:ss (UTC). */
export function formatExportDateTime(value: string | null | undefined): string {
  if (!value) return exportEmpty();
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return exportEmpty();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

export function boolYesNo(value: boolean | null | undefined): string {
  if (value === null || value === undefined) return exportEmpty();
  return value ? "Yes" : "No";
}

function textOrEmpty(value: string | null | undefined): string {
  if (value == null) return exportEmpty();
  const t = String(value).trim();
  return t === "" ? exportEmpty() : t;
}

function numberOrEmpty(value: number | null | undefined): string | number {
  if (value === null || value === undefined || Number.isNaN(value)) return exportEmpty();
  return value;
}

export const NOT_RECORDED = "Not recorded";
export const VISIT_UNKNOWN = "Visit unknown";

/** Reading columns by section. Counts are left out: an unknown number stays an empty cell. */
const TEXT_READING_SECTION: Record<string, ReadingSection> = {
  softwareVersion: "deviceStatus",
  flespiStatus: "deviceStatus",
  screenStatus: "deviceStatus",
  dotMatrixStatus: "deviceStatus",
  sshStatus: "deviceStatus",
  pmmSoftware: "deviceStatus",
  motherboardType: "hardware",
  pmmType: "hardware",
  ssdType: "storage",
  diskHealth: "storage",
  summarySsd: "storage",
  ssd: "replacements",
  motherboard: "replacements",
  sataCable: "replacements",
  imeiChanged: "replacements",
  simChanged: "replacements",
  deviceChanged: "replacements",
  pmmReplaced: "replacements",
};

/** Cell value for export (string or number for Excel typing). */
export function formatExportCell(row: Issue, colId: string): string | number {
  const section = TEXT_READING_SECTION[colId];
  if (section && row.unknownSections?.includes(section)) return VISIT_UNKNOWN;
  const value = formatStoredCell(row, colId);
  return section && value === exportEmpty() ? NOT_RECORDED : value;
}

function formatStoredCell(row: Issue, colId: string): string | number {
  switch (colId) {
    case "vehicleNumber":
      return textOrEmpty(row.vehicleNumber);
    case "deviceImei":
      return textOrEmpty(row.deviceImei);
    case "visitStatus":
      return visitStatusLabel(row.visitStatus);
    case "closureReason":
      return textOrEmpty(row.closureReason);
    case "repeatCount":
      return numberOrEmpty(row.repeatCount);
    case "deviceTickets":
      return textOrEmpty(formatJiraTicketDisplay(row.deviceTickets) || null);
    case "softwareVersion":
      return textOrEmpty(row.softwareVersion);
    case "flespiStatus":
      return textOrEmpty(row.flespiStatus);
    case "screenStatus":
      return textOrEmpty(row.screenStatus);
    case "dotMatrixStatus":
      return textOrEmpty(row.dotMatrixStatus);
    case "sshStatus":
      return boolYesNo(row.sshStatus);
    case "pmmSoftware":
      return textOrEmpty(row.pmmSoftware);
    case "issueType":
      return textOrEmpty(row.issueType);
    case "motherboardIssue":
      return textOrEmpty(row.motherboardIssue);
    case "pmmIssue":
      return textOrEmpty(row.pmmIssue);
    case "ssdIssue":
      return textOrEmpty(row.ssdIssue);
    case "otherIssue":
      return textOrEmpty(row.otherIssue);
    case "motherboardType":
      return textOrEmpty(row.motherboardType);
    case "pmmType":
      return textOrEmpty(row.pmmType);
    case "ssdType":
      return textOrEmpty(row.ssdType);
    case "diskHealth":
      if (row.diskHealth === null || row.diskHealth === undefined) return exportEmpty();
      return row.diskHealth ? "Healthy" : "Unhealthy";
    case "powerOnHours":
      return numberOrEmpty(row.powerOnHours);
    case "powerCycles":
      return numberOrEmpty(row.powerCycles);
    case "powerOffCount":
      return numberOrEmpty(row.powerOffCount);
    case "lifetime":
      return numberOrEmpty(row.lifetime);
    case "summarySsd":
      return textOrEmpty(row.summarySsd);
    case "ssd":
      return textOrEmpty(row.ssd);
    case "motherboard":
      return textOrEmpty(row.motherboard);
    case "sataCable":
      return textOrEmpty(row.sataCable);
    case "imeiChanged": {
      const v = formatReplacementDbValueForDisplay(row.imeiChanged);
      return v === "—" ? exportEmpty() : v;
    }
    case "simChanged": {
      const v = formatReplacementDbValueForDisplay(row.simChanged);
      return v === "—" ? exportEmpty() : v;
    }
    case "deviceChanged":
      return boolYesNo(row.deviceChanged);
    case "pmmReplaced":
      return boolYesNo(row.pmmReplaced);
    case "jordanReported":
      return boolYesNo(row.jordanReported);
    case "jordanReviewedBy":
      return textOrEmpty(row.jordanReviewedBy);
    case "jordanReportedAt":
      return formatExportDateTime(row.jordanReportedAt);
    case "jordanReportNote":
      return textOrEmpty(row.jordanReportNote);
    case "jordanReportUrl":
      return textOrEmpty(row.jordanReportUrl);
    case "createdByName":
      return textOrEmpty(row.createdByName);
    case "editedByName":
      return textOrEmpty(row.editedByName);
    case "editedAt":
      return formatExportDateTime(row.editedAt);
    case "createdAt":
      return formatExportDateTime(row.createdAt);
    case "description":
      return textOrEmpty(row.description);
    default:
      return exportEmpty();
  }
}

export function resolveExportColumns<T extends { id: string }>(columns: T[]): T[] {
  return columns.filter((c) => !INTERNAL_COLUMN_IDS.has(c.id));
}

export function exportHeaderForColumn(col: { id: string; label?: string }): string {
  return ISSUE_EXPORT_HEADERS[col.id] ?? col.label ?? col.id;
}

export type IssueExportTable = {
  headers: string[];
  columnIds: string[];
  rows: (string | number)[][];
};

export function buildIssueExportTable(
  rows: Issue[],
  columns: { id: string; label?: string }[],
): IssueExportTable {
  const exportCols = resolveExportColumns(columns);
  const headers = exportCols.map(exportHeaderForColumn);
  const columnIds = exportCols.map((c) => c.id);
  const dataRows = rows.map((row) => exportCols.map((c) => formatExportCell(row, c.id)));
  return { headers, columnIds, rows: dataRows };
}

/** Excel runs a CSV cell that starts like a formula. A leading apostrophe makes it plain text; real numbers are left alone. */
function defuseFormula(s: string): string {
  return /^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[+-]?[\d.,\s]*$/.test(s)) ? `'${s}` : s;
}

/** RFC 4180 escaping; wraps fields containing commas, quotes, or newlines. */
export function escapeCsvField(value: string | number): string {
  const s = value == null ? "" : typeof value === "number" ? String(value) : defuseFormula(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildIssueCsvString(table: IssueExportTable): string {
  const headerLine = table.headers.map(escapeCsvField).join(",");
  const body = table.rows.map((row) => row.map(escapeCsvField).join(",")).join("\r\n");
  return body ? `${headerLine}\r\n${body}` : headerLine;
}

/** UTF-8 BOM so Excel opens non-ASCII correctly. */
export function buildIssueCsvBlob(table: IssueExportTable): Blob {
  const csv = buildIssueCsvString(table);
  const bom = "\uFEFF";
  return new Blob([bom + csv], { type: "text/csv;charset=utf-8;" });
}

export async function buildIssueXlsxBlob(
  table: IssueExportTable,
  meta?: IssueExcelMeta,
): Promise<Blob> {
  const { buildIssueXlsxBlob: buildStyled } = await import("@/lib/issues/export-xlsx");
  return buildStyled(table, meta);
}

function stamp(): string {
  return new Date().toISOString().slice(0, 10);
}

export function issueExportFilename(
  format: IssueExportFormat,
  scope: IssueExportScope,
  selectedCount?: number,
): string {
  const date = stamp();
  if (scope === "selected") {
    const n = selectedCount ?? 0;
    return format === "xlsx"
      ? `issues-selected-${n}-${date}.xlsx`
      : `issues-selected-${n}-${date}.csv`;
  }
  return format === "xlsx" ? `issues-filtered-${date}.xlsx` : `issues-filtered-${date}.csv`;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export type IssueExportDownloadOptions = {
  scope?: IssueExportScope;
  selectedCount?: number;
  filename?: string;
  /** Excel report header only — ignored for CSV. */
  excelMeta?: IssueExcelMeta;
};

/** Build and download Issues export (CSV or Excel) from rows + visible columns. */
export async function downloadIssueExport(
  rows: Issue[],
  columns: DataTableColumn<Issue>[],
  format: IssueExportFormat,
  options?: IssueExportDownloadOptions,
): Promise<void> {
  const table = buildIssueExportTable(rows, columns);
  const scope = options?.scope ?? "filtered";
  const filename =
    options?.filename ?? issueExportFilename(format, scope, options?.selectedCount ?? rows.length);

  if (format === "xlsx") {
    triggerDownload(
      await buildIssueXlsxBlob(table, {
        ...options?.excelMeta,
        totalRecords: options?.excelMeta?.totalRecords ?? rows.length,
      }),
      filename,
    );
    return;
  }
  triggerDownload(buildIssueCsvBlob(table), filename);
}
