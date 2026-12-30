"use client";

import { useMemo } from "react";
import type { Issue } from "@/types/issue";
import { IssueCard } from "@/components/issues/IssueCard";
import { DataTable } from "@/components/data-table/DataTable";
import { TableActionButton, TableRowActions } from "@/components/data-table/TableRowActions";
import type { SortState } from "@/components/data-table/types";
import {
  ISSUES_COLUMN_OPTIONS,
  ISSUES_TABLE_COLUMNS,
  ISSUES_TABLE_GROUPS,
} from "@/config/issues-table-config";
import { useAnalyticsIssueColumns } from "@/hooks/useIssueColumns";
import { ColumnSelector } from "@/components/issues/ColumnSelector";
import { getIssueRowKey } from "@/lib/issue-row-utils";
import { formatJordanTooltip } from "@/lib/issues/jordan-tooltip";

type Props = {
  items: Issue[];
  loading: boolean;
  page: number;
  pageSize: number;
  onView: (issue: Issue) => void;
  /** Hide the Columns toolbar (e.g. compact embeds). Default false. */
  hideColumnControls?: boolean;
};

/**
 * Analytics issue results table.
 * Column definitions/groups come from Issues Manager (`ISSUES_TABLE_*`).
 * Order/visibility use the same preference engine as Issues, with a separate
 * Analytics localStorage key so reordering here never changes Issues Manager.
 */
export function AnalyticsIssuesResultTable({
  items,
  loading,
  page,
  pageSize,
  onView,
  hideColumnControls = false,
}: Props) {
  const columnKeys = useMemo(() => ISSUES_TABLE_COLUMNS.map((c) => c.id), []);
  const {
    visibleKeys,
    columnOrder,
    visibilityKey,
    toggleColumn,
    reorderColumns,
    resetColumns,
    resetColumnOrder,
    showAllColumns,
    hideAllColumns,
    isLocked,
  } = useAnalyticsIssueColumns(columnKeys);

  const sort: SortState = useMemo(() => ({ key: "createdAt", direction: "desc" }), []);

  return (
    <div className="space-y-2">
      {hideColumnControls ? null : (
        <div className="analytics-no-print flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-ink-muted">
            Column choices here are kept separate from the Issues page.
          </p>
          <ColumnSelector
            columns={ISSUES_COLUMN_OPTIONS}
            visibleKeys={visibleKeys}
            columnOrder={columnOrder}
            onToggleColumn={toggleColumn}
            onReorderColumns={reorderColumns}
            onShowAll={showAllColumns}
            onHideAll={hideAllColumns}
            onResetVisibility={resetColumns}
            onResetColumnOrder={resetColumnOrder}
            isColumnLocked={isLocked}
          />
        </div>
      )}
      <DataTable
        rows={items}
        loading={loading}
        columnGroups={ISSUES_TABLE_GROUPS}
        visibleColumnIds={visibleKeys}
        columnOrder={columnOrder}
        visibilityKey={visibilityKey}
        sort={sort}
        onSortChange={() => undefined}
        onColumnOrderChange={reorderColumns}
        rowKey={getIssueRowKey}
        getRowTitle={formatJordanTooltip}
        page={page}
        pageSize={pageSize}
        enableSelection={false}
        renderCard={(row) => <IssueCard issue={row} />}
        emptyTitle="No records here"
        emptyDescription="Choose another number or widen the date range."
        narrowActions
        renderActions={(row) => (
          <TableRowActions>
            <TableActionButton variant="secondary" onClick={() => onView(row)}>
              View
            </TableActionButton>
          </TableRowActions>
        )}
      />
    </div>
  );
}
