/**
 * Excel presentation layer for Issues exports.
 * Consumes IssueExportTable from the shared pipeline — does not remap data.
 * Uses ExcelJS (not xlsx-js-style) so styling cannot wipe cell values.
 */

import ExcelJS from "exceljs";
import type { IssueExportTable } from "@/lib/issues/export-pipeline";
import { buildJiraTicketUrl } from "@/lib/jira-ticket";
import { parseSafeJordanReportUrl } from "@/lib/jordan-report-url";

export type IssueExcelMeta = {
  generatedAt?: Date;
  generatedBy?: string;
  filterSummary?: string[];
  totalRecords?: number;
};

/** Title + meta + blank spacer (rows 1–7). Group header = 8, column header = 9, data from 10. */
export const ISSUE_EXCEL_TITLE_ROWS = 7;
export const ISSUE_EXCEL_GROUP_HEADER_ROW = ISSUE_EXCEL_TITLE_ROWS + 1;
export const ISSUE_EXCEL_COLUMN_HEADER_ROW = ISSUE_EXCEL_TITLE_ROWS + 2;
export const ISSUE_EXCEL_DATA_START_ROW = ISSUE_EXCEL_COLUMN_HEADER_ROW + 1;

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

const COLORS = {
  headerBg: "1E3A5F",
  headerFg: "FFFFFF",
  band: "F8FAFC",
  repeatYellow: "FEF3C7",
  repeatRed: "FECACA",
  statusOpen: "FFEDD5",
  statusResolved: "DCFCE7",
  critical: "FEE2E2",
  issueField: "EFF6FF",
  link: "0563C1",
} as const;

/** Logical column groups — mirrors issues-table-config groupings. */
const COLUMN_GROUP_DEF: Record<string, { label: string; bg: string; fg: string }> = {
  vehicleNumber: { label: "Device", bg: "475569", fg: "FFFFFF" },
  deviceImei: { label: "Device", bg: "475569", fg: "FFFFFF" },
  repeatCount: { label: "Device", bg: "475569", fg: "FFFFFF" },
  deviceTickets: { label: "Device", bg: "475569", fg: "FFFFFF" },
  softwareVersion: { label: "Status", bg: "4A6FA5", fg: "FFFFFF" },
  flespiStatus: { label: "Status", bg: "4A6FA5", fg: "FFFFFF" },
  screenStatus: { label: "Status", bg: "4A6FA5", fg: "FFFFFF" },
  dotMatrixStatus: { label: "Status", bg: "4A6FA5", fg: "FFFFFF" },
  sshStatus: { label: "Status", bg: "4A6FA5", fg: "FFFFFF" },
  pmmSoftware: { label: "Status", bg: "4A6FA5", fg: "FFFFFF" },
  issueType: { label: "Issue", bg: "8B5A2B", fg: "FFFFFF" },
  motherboardIssue: { label: "Issue", bg: "8B5A2B", fg: "FFFFFF" },
  pmmIssue: { label: "Issue", bg: "8B5A2B", fg: "FFFFFF" },
  ssdIssue: { label: "Issue", bg: "8B5A2B", fg: "FFFFFF" },
  otherIssue: { label: "Issue", bg: "8B5A2B", fg: "FFFFFF" },
  motherboardType: { label: "Hardware", bg: "6B5B95", fg: "FFFFFF" },
  pmmType: { label: "Hardware", bg: "6B5B95", fg: "FFFFFF" },
  ssdType: { label: "Storage", bg: "3D7A8C", fg: "FFFFFF" },
  diskHealth: { label: "Storage", bg: "3D7A8C", fg: "FFFFFF" },
  powerOnHours: { label: "Storage", bg: "3D7A8C", fg: "FFFFFF" },
  powerCycles: { label: "Storage", bg: "3D7A8C", fg: "FFFFFF" },
  powerOffCount: { label: "Storage", bg: "3D7A8C", fg: "FFFFFF" },
  lifetime: { label: "Storage", bg: "3D7A8C", fg: "FFFFFF" },
  summarySsd: { label: "Storage", bg: "3D7A8C", fg: "FFFFFF" },
  ssd: { label: "Replacements", bg: "4A7C59", fg: "FFFFFF" },
  motherboard: { label: "Replacements", bg: "4A7C59", fg: "FFFFFF" },
  sataCable: { label: "Replacements", bg: "4A7C59", fg: "FFFFFF" },
  imeiChanged: { label: "Replacements", bg: "4A7C59", fg: "FFFFFF" },
  simChanged: { label: "Replacements", bg: "4A7C59", fg: "FFFFFF" },
  deviceChanged: { label: "Replacements", bg: "4A7C59", fg: "FFFFFF" },
  pmmReplaced: { label: "Replacements", bg: "4A7C59", fg: "FFFFFF" },
  jordanReported: { label: "Jordan", bg: "0369A1", fg: "FFFFFF" },
  jordanReviewedBy: { label: "Jordan", bg: "0369A1", fg: "FFFFFF" },
  jordanReportedAt: { label: "Jordan", bg: "0369A1", fg: "FFFFFF" },
  jordanReportNote: { label: "Jordan", bg: "0369A1", fg: "FFFFFF" },
  jordanReportUrl: { label: "Jordan", bg: "0369A1", fg: "FFFFFF" },
  createdByName: { label: "Maintenance", bg: "5A6370", fg: "FFFFFF" },
  editedByName: { label: "Maintenance", bg: "5A6370", fg: "FFFFFF" },
  editedAt: { label: "Maintenance", bg: "5A6370", fg: "FFFFFF" },
  createdAt: { label: "Maintenance", bg: "5A6370", fg: "FFFFFF" },
  description: { label: "Maintenance", bg: "5A6370", fg: "FFFFFF" },
};

const DEFAULT_GROUP = { label: "Other", bg: "5A6370", fg: "FFFFFF" } as const;

const STATUS_COLUMN_IDS = new Set(["flespiStatus", "screenStatus", "dotMatrixStatus"]);

const ISSUE_FIELD_COLUMN_IDS = new Set([
  "motherboardIssue",
  "pmmIssue",
  "ssdIssue",
  "otherIssue",
]);

const WRAP_COLUMN_IDS = new Set([
  "description",
  "motherboardIssue",
  "pmmIssue",
  "ssdIssue",
  "otherIssue",
  "summarySsd",
  "ssd",
  "motherboard",
  "sataCable",
]);

type ColumnGroupSpan = {
  label: string;
  start: number;
  end: number;
  bg: string;
  fg: string;
};

export function buildColumnGroupSpans(columnIds: string[]): ColumnGroupSpan[] {
  const spans: ColumnGroupSpan[] = [];
  for (let i = 0; i < columnIds.length; i++) {
    const group = COLUMN_GROUP_DEF[columnIds[i]] ?? DEFAULT_GROUP;
    const prev = spans[spans.length - 1];
    if (prev && prev.label === group.label && prev.end === i - 1) {
      prev.end = i;
    } else {
      spans.push({ label: group.label, start: i, end: i, bg: group.bg, fg: group.fg });
    }
  }
  return spans;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function parseExcelExportDate(value: string | Date | null | undefined): Date | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const pipeline = trimmed.match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:Z)?$/,
  );
  if (pipeline) {
    return new Date(
      Date.UTC(
        Number(pipeline[1]),
        Number(pipeline[2]) - 1,
        Number(pipeline[3]),
        Number(pipeline[4]),
        Number(pipeline[5]),
        Number(pipeline[6] ?? 0),
      ),
    );
  }
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatExcelExportDate(value: Date): string {
  return `${value.getUTCDate()} ${MONTHS[value.getUTCMonth()]} ${value.getUTCFullYear()}`;
}

export function formatExcelExportTime(value: Date): string {
  return `${pad2(value.getUTCHours())}:${pad2(value.getUTCMinutes())} UTC`;
}

export function formatExcelCellDateTime(value: string | null | undefined): string {
  const d = parseExcelExportDate(value);
  if (!d) return "—";
  return `${formatExcelExportDate(d)}\n${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

export function excelEmptyDisplay(value: string | number | null | undefined): string | number {
  if (value === null || value === undefined) return "—";
  if (typeof value === "number") return value;
  return value.trim() === "" ? "—" : value;
}

/** Excel-only display; pipeline raw values remain the CSV source of truth. */
export function excelDisplayValue(
  raw: string | number,
  colId: string,
): { display: string | number; hyperlink: string | null } {
  let display: string | number = excelEmptyDisplay(raw);
  let hyperlink: string | null = null;

  if (colId === "createdAt" || colId === "editedAt" || colId === "deletedAt") {
    display = typeof raw === "string" && raw.trim() ? formatExcelCellDateTime(raw) : "—";
  }
  if (colId === "deviceImei" || colId === "vehicleNumber") {
    display = excelEmptyDisplay(raw == null || raw === "" ? "" : String(raw));
  }
  if (colId === "deviceTickets") {
    const ticketText =
      typeof raw === "string" ? raw.trim() : raw == null ? "" : String(raw).trim();
    display = ticketText || "—";
    if (ticketText) hyperlink = buildJiraTicketUrl(ticketText);
  }
  if (colId === "jordanReportUrl") {
    const urlText = typeof raw === "string" ? raw.trim() : raw == null ? "" : String(raw).trim();
    display = urlText || "—";
    hyperlink = parseSafeJordanReportUrl(urlText);
  }
  return { display, hyperlink };
}

function fillArgb(rgb: string): string {
  return `FF${rgb}`;
}

function isCriticalIssueType(value: string): boolean {
  const lower = value.toLowerCase();
  return lower.includes("critical") || lower.includes("urgent");
}

function dataFill(raw: string | number, colId: string, display: string | number, banded: boolean): string {
  if (colId === "repeatCount" && typeof raw === "number") {
    if (raw >= 5) return COLORS.repeatRed;
    if (raw >= 3) return COLORS.repeatYellow;
  }
  if (typeof display === "string") {
    const lower = display.trim().toLowerCase();
    if (STATUS_COLUMN_IDS.has(colId)) {
      if (lower === "open") return COLORS.statusOpen;
      if (lower === "resolved") return COLORS.statusResolved;
    }
  }
  if (colId === "issueType" && typeof display === "string" && display !== "—" && isCriticalIssueType(display)) {
    return COLORS.critical;
  }
  if (
    ISSUE_FIELD_COLUMN_IDS.has(colId) &&
    display !== "—" &&
    String(display).trim() !== ""
  ) {
    return COLORS.issueField;
  }
  return banded ? COLORS.band : "FFFFFF";
}

function columnMinWidth(colId: string): number {
  switch (colId) {
    case "deviceImei":
      return 18;
    case "vehicleNumber":
      return 14;
    case "description":
      return 32;
    case "motherboardIssue":
    case "pmmIssue":
    case "ssdIssue":
    case "otherIssue":
    case "summarySsd":
      return 20;
    case "createdAt":
    case "editedAt":
      return 18;
    case "issueType":
      return 14;
    case "deviceTickets":
      return 12;
    default:
      return 12;
  }
}

function cellBorder() {
  return {
    top: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
    bottom: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
    left: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
    right: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
  };
}

/**
 * Build styled Issues Report workbook from the shared export table.
 * Data rows come only from table.rows / table.columnIds / table.headers.
 */
export async function buildIssueXlsxArrayBuffer(
  table: IssueExportTable,
  meta: IssueExcelMeta = {},
): Promise<ArrayBuffer> {
  const generatedAt = meta.generatedAt ?? new Date();
  const generatedBy = meta.generatedBy?.trim() || "—";
  const totalRecords = meta.totalRecords ?? table.rows.length;
  const filterLines =
    meta.filterSummary && meta.filterSummary.length > 0
      ? meta.filterSummary.join("; ")
      : "None";

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "MNVR Issues Dashboard";
  workbook.created = generatedAt;

  const sheet = workbook.addWorksheet("Issues Report", {
    views: [{ state: "frozen", ySplit: ISSUE_EXCEL_COLUMN_HEADER_ROW }],
    pageSetup: {
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9,
    },
  });

  // Title / metadata (presentation only)
  sheet.getCell(1, 1).value = "Issues Report";
  sheet.getCell(1, 1).font = { bold: true, size: 18, color: { argb: "FF0F172A" }, name: "Calibri" };
  sheet.getCell(2, 1).value = "Export Date:";
  sheet.getCell(2, 2).value = formatExcelExportDate(generatedAt);
  sheet.getCell(3, 1).value = "Export Time:";
  sheet.getCell(3, 2).value = formatExcelExportTime(generatedAt);
  sheet.getCell(4, 1).value = "Generated By:";
  sheet.getCell(4, 2).value = generatedBy;
  sheet.getCell(5, 1).value = "Total Records:";
  sheet.getCell(5, 2).value = totalRecords;
  sheet.getCell(6, 1).value = "Applied Filters:";
  sheet.getCell(6, 2).value = filterLines;
  for (let r = 2; r <= 6; r++) {
    sheet.getCell(r, 1).font = { bold: true, size: 11, color: { argb: "FF475569" }, name: "Calibri" };
    sheet.getCell(r, 2).font = { size: 11, name: "Calibri" };
  }
  sheet.getCell(6, 2).alignment = { wrapText: true, vertical: "top" };

  const colCount = Math.max(1, table.headers.length);
  if (colCount > 1) {
    sheet.mergeCells(1, 1, 1, colCount);
    sheet.mergeCells(6, 2, 6, colCount);
  }

  // Group header row (merged spans) — row 8
  const groupHeaderRowIndex = ISSUE_EXCEL_GROUP_HEADER_ROW;
  const groupHeaderRow = sheet.getRow(groupHeaderRowIndex);
  const groupSpans = buildColumnGroupSpans(table.columnIds);
  for (const span of groupSpans) {
    const startCol = span.start + 1;
    const endCol = span.end + 1;
    if (endCol > startCol) {
      sheet.mergeCells(groupHeaderRowIndex, startCol, groupHeaderRowIndex, endCol);
    }
    const cell = groupHeaderRow.getCell(startCol);
    cell.value = span.label;
    cell.font = { bold: true, size: 11, color: { argb: fillArgb(span.fg) }, name: "Calibri" };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: fillArgb(span.bg) },
    };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: false };
    cell.border = cellBorder();
    for (let c = startCol; c <= endCol; c++) {
      const mergedCell = groupHeaderRow.getCell(c);
      mergedCell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: fillArgb(span.bg) },
      };
      mergedCell.border = cellBorder();
    }
  }
  groupHeaderRow.height = 20;

  // Column header row — row 9
  const headerRowIndex = ISSUE_EXCEL_COLUMN_HEADER_ROW;
  const headerRow = sheet.getRow(headerRowIndex);
  table.headers.forEach((header, c) => {
    const cell = headerRow.getCell(c + 1);
    cell.value = header;
    cell.font = { bold: true, size: 11, color: { argb: fillArgb(COLORS.headerFg) }, name: "Calibri" };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: fillArgb(COLORS.headerBg) },
    };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.border = cellBorder();
  });
  headerRow.height = 24;

  // Data rows — exact IssueExportTable.rows order/columns
  table.rows.forEach((row, rowIndex) => {
    const excelRow = sheet.getRow(headerRowIndex + 1 + rowIndex);
    const banded = rowIndex % 2 === 1;
    row.forEach((raw, c) => {
      const colId = table.columnIds[c] ?? "";
      const { display, hyperlink } = excelDisplayValue(raw, colId);
      const cell = excelRow.getCell(c + 1);
      const fill = dataFill(raw, colId, display, banded);

      if (colId === "deviceImei" || colId === "vehicleNumber") {
        cell.value = String(display);
        cell.numFmt = "@";
      } else {
        cell.value = display;
      }

      if (hyperlink) {
        cell.value = {
          text: String(display),
          hyperlink,
          tooltip: "Open ticket",
        };
        cell.font = {
          size: 10,
          name: "Calibri",
          color: { argb: fillArgb(COLORS.link) },
          underline: true,
        };
      } else {
        cell.font = { size: 10, name: "Calibri", color: { argb: "FF0F172A" } };
      }

      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: fillArgb(fill) },
      };
      const wrap = WRAP_COLUMN_IDS.has(colId);
      cell.alignment = {
        vertical: wrap ? "top" : "middle",
        horizontal: "left",
        wrapText: wrap || colId === "createdAt" || colId === "editedAt",
      };
      cell.border = cellBorder();
    });
    excelRow.commit();
  });

  // Column widths from data
  table.headers.forEach((header, colIndex) => {
    let max = header.length;
    for (const row of table.rows) {
      const cell = row[colIndex];
      const text = cell == null ? "" : String(cell);
      const lineLen = Math.max(...text.split("\n").map((line) => line.length), 0);
      if (lineLen > max) max = lineLen;
    }
    const colId = table.columnIds[colIndex];
    const min = columnMinWidth(colId ?? "");
    sheet.getColumn(colIndex + 1).width = Math.min(42, Math.max(min, Math.min(max + 2, 36)));
  });

  // AutoFilter on header row
  if (table.headers.length > 0) {
    const lastCol = table.headers.length;
    const lastDataRow = headerRowIndex + Math.max(table.rows.length, 1);
    sheet.autoFilter = {
      from: { row: headerRowIndex, column: 1 },
      to: { row: lastDataRow, column: lastCol },
    };
  }

  // Repeat header row when printing
  sheet.pageSetup.printTitlesRow = `${headerRowIndex}:${headerRowIndex}`;

  const out = await workbook.xlsx.writeBuffer();
  if (out instanceof ArrayBuffer) return out;
  // Node Buffer / Uint8Array
  const view = out as ArrayBufferView;
  const copy = new Uint8Array(view.byteLength);
  copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  return copy.buffer;
}

export async function buildIssueXlsxBlob(
  table: IssueExportTable,
  meta?: IssueExcelMeta,
): Promise<Blob> {
  const buffer = await buildIssueXlsxArrayBuffer(table, meta);
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
