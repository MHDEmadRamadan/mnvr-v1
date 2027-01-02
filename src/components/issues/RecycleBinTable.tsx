"use client";

import { memo, useCallback } from "react";
import type { RowSelectionState } from "@tanstack/react-table";
import type { Issue } from "@/types/issue";
import { Button } from "@/components/ui/button";
import { IssueCard, RECYCLE_BIN_CARD_SORTS } from "@/components/issues/IssueCard";
import { DataTable } from "@/components/data-table/DataTable";
import { TableActionButton, TableRowActions } from "@/components/data-table/TableRowActions";
import type { SortState } from "@/components/data-table/types";
import { RECYCLE_BIN_TABLE_GROUPS } from "@/config/recycle-bin-table-config";
import { getIssueRowKey } from "@/lib/issue-row-utils";
import { isRecycleBinRestoreEligible } from "@/lib/issues/recycle-bin-retention";

type RecycleBinTableProps = {
  items: Issue[];
  loading: boolean;
  sort: SortState;
  page: number;
  pageSize: number;
  rowSelection: RowSelectionState;
  onRowSelectionChange: (state: RowSelectionState) => void;
  onSortChange: (next: SortState) => void;
  onRestore: (issue: Issue) => void;
  onPermanentDelete: (issue: Issue) => void;
  /** The list could not be loaded, so an empty table does not mean an empty bin. */
  failed: boolean;
  filtered: boolean;
  onClearFilters: () => void;
};

export const RecycleBinTable = memo(function RecycleBinTable({
  items,
  loading,
  sort,
  page,
  pageSize,
  rowSelection,
  onRowSelectionChange,
  onSortChange,
  onRestore,
  onPermanentDelete,
  failed,
  filtered,
  onClearFilters,
}: RecycleBinTableProps) {
  const renderActions = useCallback(
    (row: Issue) => (
      <TableRowActions>
        <TableActionButton
          variant="secondary"
          disabled={!isRecycleBinRestoreEligible(row.deletedAt, new Date())}
          title={
            isRecycleBinRestoreEligible(row.deletedAt, new Date())
              ? "Restore to Issues"
              : "The 30 days are over. This issue will be removed automatically."
          }
          onClick={() => onRestore(row)}
        >
          Restore
        </TableActionButton>
        <TableActionButton variant="destructive" onClick={() => onPermanentDelete(row)}>
          Delete permanently
        </TableActionButton>
      </TableRowActions>
    ),
    [onRestore, onPermanentDelete],
  );

  return (
    <DataTable
      rows={items}
      loading={loading}
      columnGroups={RECYCLE_BIN_TABLE_GROUPS}
      visibleColumnIds={new Set(RECYCLE_BIN_TABLE_GROUPS[0].columns.map((c) => c.id))}
      visibilityKey="recycle-bin-v1"
      sort={sort}
      page={page}
      pageSize={pageSize}
      rowKey={getIssueRowKey}
      onSortChange={onSortChange}
      renderActions={renderActions}
      enableSelection
      rowSelection={rowSelection}
      onRowSelectionChange={onRowSelectionChange}
      skeletonRows={pageSize}
      embedded
      renderCard={(row) => <IssueCard issue={row} />}
      cardSorts={RECYCLE_BIN_CARD_SORTS}
      emptyTitle={failed ? "Nothing to show yet" : filtered ? "No deleted issues match these filters" : "Recycle Bin is empty"}
      emptyAction={
        filtered && !failed ? (
          <Button variant="secondary" size="sm" onClick={onClearFilters}>
            Show all deleted issues
          </Button>
        ) : undefined
      }
      emptyDescription={
        failed ? "Nothing was removed. Try again in a moment." : "Deleted issues appear here for 30 days, then are permanently removed."
      }
    />
  );
});
