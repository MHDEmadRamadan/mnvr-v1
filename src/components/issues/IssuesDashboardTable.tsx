"use client";

import { memo, useCallback, type ReactNode } from "react";
import type { RowSelectionState } from "@tanstack/react-table";
import type { Issue } from "@/types/issue";
import { IssueCard, ISSUE_CARD_SORTS } from "@/components/issues/IssueCard";
import { DataTable } from "@/components/data-table/DataTable";
import { TableActionButton, TableRowActions } from "@/components/data-table/TableRowActions";
import type { SortState } from "@/components/data-table/types";
import { ISSUES_TABLE_GROUPS } from "@/config/issues-table-config";
import { getIssueRowKey } from "@/lib/issue-row-utils";
import { formatJordanTooltip } from "@/lib/issues/jordan-tooltip";

type IssuesDashboardTableProps = {
  items: Issue[];
  loading: boolean;
  visibleKeys: Set<string>;
  columnOrder: string[];
  visibilityKey: string;
  sort: SortState;
  page: number;
  pageSize: number;
  rowSelection: RowSelectionState;
  onRowSelectionChange: (state: RowSelectionState) => void;
  onSortChange: (next: SortState) => void;
  onColumnOrderChange: (fromId: string, toId: string) => void;
  onView: (issue: Issue) => void;
  onEdit: (issue: Issue) => void;
  onDelete: (issue: Issue) => void;
  onCopy: (issue: Issue) => void;
  canDelete?: boolean;
  emptyTitle: string;
  emptyDescription: string;
  emptyAction?: ReactNode;
};

export const IssuesDashboardTable = memo(function IssuesDashboardTable({
  items,
  loading,
  visibleKeys,
  columnOrder,
  visibilityKey,
  sort,
  page,
  pageSize,
  rowSelection,
  onRowSelectionChange,
  onSortChange,
  onColumnOrderChange,
  onView,
  onEdit,
  onDelete,
  onCopy,
  canDelete = false,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: IssuesDashboardTableProps) {
  const renderActions = useCallback(
    (row: Issue) => (
      <TableRowActions>
        <TableActionButton variant="secondary" onClick={() => onView(row)}>
          View
        </TableActionButton>
        <TableActionButton variant="secondary" onClick={() => onEdit(row)}>
          Edit
        </TableActionButton>
        <TableActionButton variant="secondary" onClick={() => onCopy(row)} title="Copy maintenance record to clipboard">
          Copy
        </TableActionButton>
        {canDelete ? (
          <TableActionButton variant="destructive" onClick={() => onDelete(row)}>
            Delete
          </TableActionButton>
        ) : null}
      </TableRowActions>
    ),
    [onView, onEdit, onDelete, onCopy, canDelete],
  );

  const getRowTitle = useCallback((row: Issue) => formatJordanTooltip(row), []);

  return (
    <DataTable
      rows={items}
      loading={loading}
      columnGroups={ISSUES_TABLE_GROUPS}
      visibleColumnIds={visibleKeys}
      columnOrder={columnOrder}
      visibilityKey={visibilityKey}
      sort={sort}
      page={page}
      pageSize={pageSize}
      rowKey={getIssueRowKey}
      onSortChange={onSortChange}
      onColumnOrderChange={onColumnOrderChange}
      renderActions={renderActions}
      getRowTitle={getRowTitle}
      enableSelection
      rowSelection={rowSelection}
      onRowSelectionChange={onRowSelectionChange}
      skeletonRows={pageSize}
      embedded
      renderCard={(row) => <IssueCard issue={row} />}
      cardSorts={ISSUE_CARD_SORTS}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      emptyAction={emptyAction}
    />
  );
});
