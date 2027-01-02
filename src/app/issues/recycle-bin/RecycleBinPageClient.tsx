"use client";

import { useCallback, useMemo, useState } from "react";
import type { RowSelectionState } from "@tanstack/react-table";
import type { Issue } from "@/types/issue";
import { useIssues } from "@/hooks/useIssues";
import { useUrlSyncedFilters } from "@/hooks/useUrlSyncedFilters";
import { useToasts } from "@/hooks/useToasts";
import { toIssueQueryFilters } from "@/lib/issue-filters";
import { hasActiveIssueFilters } from "@/lib/issue-filters-utils";
import { ISSUES_DEFAULT_PAGE_SIZE } from "@/lib/issues/pagination-config";
import { toUserMessage } from "@/lib/user-error";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { dashboardPanel } from "@/components/issues/dashboard-ui";
import { IssueFilters } from "@/components/IssueFilters";
import { RecycleBinToolbar } from "@/components/issues/RecycleBinToolbar";
import { RecycleBinTable } from "@/components/issues/RecycleBinTable";
import type { SortState } from "@/components/data-table/types";
import { IssuePagination } from "@/components/IssuePagination";
import { DeleteConfirmModal } from "@/components/DeleteConfirmModal";
import { Toasts } from "@/components/Toasts";

export default function RecycleBinPageClient() {
  const {
    filters, debouncedFilters, initialFilterState,
    handleFilterChange: onFilterChange, clearFilters: onClearFilters,
  } = useUrlSyncedFilters();
  const { toasts, pushToast, dismissToast } = useToasts();

  const [pageSize, setPageSize] = useState(ISSUES_DEFAULT_PAGE_SIZE);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState>({ key: "deletedAt", direction: "desc" });
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});

  const deselectIds = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setRowSelection((prev) => {
      let changed = false;
      const next: RowSelectionState = { ...prev };
      for (const id of ids) {
        if (next[id]) {
          delete next[id];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const queryFilters = useMemo(() => toIssueQueryFilters(debouncedFilters), [debouncedFilters]);

  const queryParams = useMemo(
    () => ({ filters: queryFilters, page, pageSize, sort, scope: "recycleBin" as const }),
    [queryFilters, page, pageSize, sort],
  );

  const {
    items,
    total,
    safePage,
    loading,
    error,
    refetch,
    restore,
    restoreMany,
    permanentDelete,
    permanentDeleteMany,
  } = useIssues(queryParams, { scope: "recycleBin", onRemovedIds: deselectIds });

  const [restoreTarget, setRestoreTarget] = useState<Issue | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Issue | null>(null);
  const [bulkRestoreOpen, setBulkRestoreOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const selectedIds = useMemo(
    () => Object.keys(rowSelection).filter((id) => rowSelection[id]),
    [rowSelection],
  );

  const handleFilterChange = useCallback((next: Parameters<typeof onFilterChange>[0]) => {
    onFilterChange(next);
    setPage(1);
    setRowSelection({});
  }, [onFilterChange]);

  const handleSortChange = useCallback((next: SortState) => {
    setSort(next);
    setPage(1);
  }, []);

  const clearFilters = useCallback(() => {
    onClearFilters();
    setPage(1);
    setRowSelection({});
  }, [onClearFilters]);

  const issueLabel = (issue: Issue | null) =>
    issue
      ? [issue.issueType, issue.deviceImei, issue.vehicleNumber].filter(Boolean).join(" · ") ||
        issue.description ||
        "this issue"
      : "";

  const handleConfirmRestore = useCallback(async () => {
    if (!restoreTarget) return;
    try {
      await restore(restoreTarget.id);
      pushToast("success", "Issue restored");
      setRestoreTarget(null);
    } catch (e) {
      pushToast("error", toUserMessage(e, "Restore failed"));
    }
  }, [restoreTarget, restore, pushToast]);

  const handleConfirmBulkRestore = useCallback(async () => {
    try {
      const ids = [...selectedIds];
      await restoreMany(ids);
      pushToast("success", `Restored ${ids.length} issues`);
      setBulkRestoreOpen(false);
    } catch (e) {
      pushToast("error", toUserMessage(e, "Bulk restore failed"));
    }
  }, [selectedIds, restoreMany, pushToast]);

  const handleConfirmPermanentDelete = useCallback(async () => {
    if (!deleteTarget) return;
    try {
      await permanentDelete(deleteTarget.id);
      pushToast("success", "Issue permanently deleted");
      setDeleteTarget(null);
    } catch (e) {
      pushToast("error", toUserMessage(e, "Permanent delete failed"));
    }
  }, [deleteTarget, permanentDelete, pushToast]);

  const handleConfirmBulkPermanentDelete = useCallback(async () => {
    try {
      const ids = [...selectedIds];
      await permanentDeleteMany(ids);
      pushToast("success", `Permanently deleted ${ids.length} issues`);
      setBulkDeleteOpen(false);
    } catch (e) {
      pushToast("error", toUserMessage(e, "Bulk permanent delete failed"));
    }
  }, [selectedIds, permanentDeleteMany, pushToast]);

  return (
    <div className="space-y-4">
      <PageHeader
        title="Recycle Bin"
        description="Deleted issues stay here for 30 days, then they are removed for good."
      />

      {error ? (
        <Alert
          title={items.length > 0 ? "The list may be out of date" : "Deleted issues could not be loaded"}
          action={
            <Button variant="secondary" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          }
        >
          {error}
        </Alert>
      ) : null}

      <div className={`${dashboardPanel} flex flex-col`}>
        <IssueFilters
          value={filters}
          onChange={handleFilterChange}
          resetState={initialFilterState}
          recycleBinOnly
          actions={
            <RecycleBinToolbar
              selectedCount={selectedIds.length}
              onBulkRestore={() => setBulkRestoreOpen(true)}
              onBulkPermanentDelete={() => setBulkDeleteOpen(true)}
            />
          }
        />

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-t border-line">
          <RecycleBinTable
            items={items}
            loading={loading}
            sort={sort}
            page={safePage}
            pageSize={pageSize}
            rowSelection={rowSelection}
            onRowSelectionChange={setRowSelection}
            onSortChange={handleSortChange}
            onRestore={setRestoreTarget}
            onPermanentDelete={setDeleteTarget}
            failed={!!error}
            filtered={hasActiveIssueFilters(filters)}
            onClearFilters={clearFilters}
          />

          <IssuePagination
            embedded
            page={safePage}
            pageSize={pageSize}
            total={total}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
              setRowSelection({});
            }}
          />
        </div>
      </div>

      <DeleteConfirmModal
        open={!!restoreTarget}
        title="Restore issue?"
        description={
          restoreTarget
            ? `Restore “${issueLabel(restoreTarget)}” to the active Issues list?`
            : ""
        }
        confirmLabel="Restore"
        tone="default"
        busyLabel="Restoring…"
        onClose={() => setRestoreTarget(null)}
        onConfirm={handleConfirmRestore}
      />

      <DeleteConfirmModal
        open={bulkRestoreOpen}
        title={`Restore ${selectedIds.length} issues?`}
        description="Selected issues will reappear on the Issues page."
        confirmLabel="Restore"
        tone="default"
        busyLabel="Restoring…"
        onClose={() => setBulkRestoreOpen(false)}
        onConfirm={handleConfirmBulkRestore}
      />

      <DeleteConfirmModal
        open={!!deleteTarget}
        title="Permanently delete issue?"
        description={
          deleteTarget
            ? `Permanently delete “${issueLabel(deleteTarget)}”? This cannot be undone and removes related device data when no other issues remain on that device.`
            : ""
        }
        confirmLabel="Delete permanently"
        busyLabel="Deleting…"
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmPermanentDelete}
      />

      <DeleteConfirmModal
        open={bulkDeleteOpen}
        title={`Permanently delete ${selectedIds.length} issues?`}
        description="This cannot be undone. Related device/vehicle data is removed when no other issues remain on those devices."
        confirmLabel="Delete permanently"
        busyLabel="Deleting…"
        onClose={() => setBulkDeleteOpen(false)}
        onConfirm={handleConfirmBulkPermanentDelete}
      />

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
