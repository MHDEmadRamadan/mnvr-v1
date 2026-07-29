/**
 * Issues CSV/Excel download helpers — thin wrappers over the shared export pipeline.
 */

import type { Issue } from "@/types/issue";
import type { DataTableColumn } from "@/components/data-table/types";
import {
  downloadIssueExport,
  type IssueExportDownloadOptions,
  type IssueExportFormat,
  type IssueExportScope,
} from "@/lib/issues/export-pipeline";

export type { IssueExportDownloadOptions, IssueExportFormat, IssueExportScope };

export async function exportIssues(
  rows: Issue[],
  columns: DataTableColumn<Issue>[],
  format: IssueExportFormat,
  options?: IssueExportDownloadOptions,
): Promise<void> {
  await downloadIssueExport(rows, columns, format, options);
}

export {
  formatMaintenanceRecordForClipboard,
  copyMaintenanceRecordToClipboard,
} from "@/lib/issues/format-maintenance-record-clipboard";
