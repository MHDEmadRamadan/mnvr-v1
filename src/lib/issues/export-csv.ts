/**
 * Issues CSV/Excel download helpers — thin wrappers over the shared export pipeline.
 */

import type { Issue } from "@/types/issue";
import type { DataTableColumn } from "@/components/data-table/types";
import {
  downloadIssueExport,
  type IssueExportFormat,
  type IssueExportScope,
} from "@/lib/issues/export-pipeline";

/** @deprecated Prefer downloadIssueExport — kept for callers expecting CSV-only API. */
export function exportIssuesToCsv(
  rows: Issue[],
  columns: DataTableColumn<Issue>[],
  filename?: string,
): void {
  downloadIssueExport(rows, columns, "csv", {
    scope: "filtered",
    filename: filename ?? undefined,
  });
}

export function exportIssues(
  rows: Issue[],
  columns: DataTableColumn<Issue>[],
  format: IssueExportFormat,
  options?: { scope?: IssueExportScope; selectedCount?: number; filename?: string },
): void {
  downloadIssueExport(rows, columns, format, options);
}

export {
  formatMaintenanceRecordForClipboard,
  copyMaintenanceRecordToClipboard,
} from "@/lib/issues/format-maintenance-record-clipboard";

export type { IssueExportFormat, IssueExportScope } from "@/lib/issues/export-pipeline";
