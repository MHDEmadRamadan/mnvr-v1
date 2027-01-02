"use client";

import { useCallback, useMemo, useState } from "react";
import type { RowSelectionState } from "@tanstack/react-table";
import type { Issue, IssueCreateInput, IssueUpdateInput } from "@/types/issue";
import { useIssues } from "@/hooks/useIssues";
import { useAuth } from "@/contexts/AuthContext";
import { useIssueColumns } from "@/hooks/useIssueColumns";
import { useUrlSyncedFilters } from "@/hooks/useUrlSyncedFilters";
import { useToasts } from "@/hooks/useToasts";
import {
  describeFilterState,
  toIssueQueryFilters,
} from "@/lib/issue-filters";
import { hasActiveIssueFilters } from "@/lib/issue-filters-utils";
import { ESSENTIAL_ISSUE_COLUMNS, ISSUES_COLUMN_OPTIONS, ISSUES_TABLE_COLUMNS } from "@/config/issues-table-config";
import { exportIssues, copyMaintenanceRecordToClipboard } from "@/lib/issues/export-csv";
import type { IssueExportFormat, IssueExportScope } from "@/lib/issues/export-pipeline";
import { resolveVisibleOrderedColumns } from "@/lib/issues/column-order";
import { editRefusal } from "@/lib/issues/edit-permission";
import { VehicleConfirmationError } from "@/lib/maintenance-record-rpc";
import { fetchIssuesForExport, fetchIssuesForSelectedExport } from "@/lib/issues-api";
import { ISSUES_DEFAULT_PAGE_SIZE } from "@/lib/issues/pagination-config";
import { toUserMessage } from "@/lib/user-error";
import { dashboardPanel } from "@/components/issues/dashboard-ui";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { PageHeader } from "@/components/ui/page-header";
import { IssueKpiCards } from "@/components/IssueKpiCards";
import { IssueFilters } from "@/components/IssueFilters";
import { VisitStatusTabs } from "@/components/issues/VisitStatusTabs";
import { IssuesToolbar } from "@/components/issues/IssuesToolbar";
import { IssuesDashboardTable } from "@/components/issues/IssuesDashboardTable";
import { IssueViewDrawer } from "@/components/issues/IssueViewDrawer";
import type { SortState } from "@/components/data-table/types";
import { IssuePagination } from "@/components/IssuePagination";
import { IssueModal } from "@/components/IssueModal";
import { DeleteConfirmModal } from "@/components/DeleteConfirmModal";
import { Toasts } from "@/components/Toasts";

type ModalMode = "closed" | "create" | "edit";

export default function IssuesPageClient() {
  const { isAdmin, profile } = useAuth();
  const {
    filters, debouncedFilters, initialFilterState,
    handleFilterChange: onFilterChange, clearFilters: onClearFilters,
  } = useUrlSyncedFilters();
  const { toasts, pushToast, dismissToast } = useToasts();

  const [pageSize, setPageSize] = useState(ISSUES_DEFAULT_PAGE_SIZE);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortState>({ key: "createdAt", direction: "desc" });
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
    showOnlyColumns,
    isLocked,
  } = useIssueColumns(columnKeys);

  const queryFilters = useMemo(() => toIssueQueryFilters(debouncedFilters), [debouncedFilters]);

  const queryParams = useMemo(
    () => ({ filters: queryFilters, page, pageSize, sort }),
    [queryFilters, page, pageSize, sort],
  );

  const {
    items,
    total,
    safePage,
    kpis,
    loading,
    error,
    refetch,
    create,
    update,
    remove,
    removeMany,
  } = useIssues(queryParams, { onRemovedIds: deselectIds });

  const [exporting, setExporting] = useState(false);
  const [modalMode, setModalMode] = useState<ModalMode>("closed");
  const [editingIssue, setEditingIssue] = useState<Issue | null>(null);
  const [viewIssue, setViewIssue] = useState<Issue | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Issue | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const selectedIds = useMemo(
    () => Object.keys(rowSelection).filter((id) => rowSelection[id]),
    [rowSelection],
  );

  const visibleExportColumns = useMemo(
    () => resolveVisibleOrderedColumns(ISSUES_TABLE_COLUMNS, columnOrder, visibleKeys),
    [columnOrder, visibleKeys],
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

  const filtered = hasActiveIssueFilters(filters);

  const openCreate = useCallback(() => {
    setEditingIssue(null);
    setModalMode("create");
  }, []);

  const openEdit = useCallback(
    (issue: Issue) => {
      const refusal = editRefusal(issue, { isAdmin, userId: profile?.id });
      if (refusal) {
        pushToast("error", refusal);
        return;
      }
      setEditingIssue(issue);
      setModalMode("edit");
    },
    [isAdmin, profile?.id, pushToast],
  );

  const closeModal = useCallback(() => {
    setModalMode("closed");
    setEditingIssue(null);
  }, []);

  const handleCopyRow = useCallback(
    async (issue: Issue) => {
      try {
        await copyMaintenanceRecordToClipboard(issue);
        pushToast("success", "Maintenance record copied to clipboard.");
      } catch {
        pushToast("error", "Could not copy maintenance record to clipboard.");
      }
    },
    [pushToast],
  );

  const handleExport = useCallback(
    async (scope: IssueExportScope, format: IssueExportFormat) => {
      if (exporting) return;
      if (scope === "selected" && selectedIds.length === 0) {
        pushToast("error", "Select at least one row to export");
        return;
      }
      if (scope === "filtered" && total === 0) {
        pushToast("error", "No rows to export");
        return;
      }

      setExporting(true);
      try {
        const rows =
          scope === "selected"
            ? await fetchIssuesForSelectedExport(selectedIds)
            : await fetchIssuesForExport(queryFilters, sort);

        if (rows.length === 0) {
          pushToast(
            "error",
            scope === "selected"
              ? "Selected rows are no longer available"
              : "No rows to export",
          );
          return;
        }

        await exportIssues(rows, visibleExportColumns, format, {
          scope,
          selectedCount: scope === "selected" ? selectedIds.length : undefined,
          excelMeta:
            format === "xlsx"
              ? {
                  generatedAt: new Date(),
                  generatedBy: profile?.fullName?.trim() || profile?.email || "—",
                  filterSummary:
                    scope === "filtered"
                      ? describeFilterState(debouncedFilters)
                      : ["Selected rows only"],
                  totalRecords: rows.length,
                }
              : undefined,
        });
        pushToast(
          "success",
          scope === "selected"
            ? `Exported ${rows.length.toLocaleString()} selected row${rows.length === 1 ? "" : "s"}`
            : `Exported ${rows.length.toLocaleString()} filtered row${rows.length === 1 ? "" : "s"}`,
        );
      } catch (e) {
        pushToast("error", toUserMessage(e, "Export failed"));
      } finally {
        setExporting(false);
      }
    },
    [
      exporting,
      selectedIds,
      total,
      queryFilters,
      sort,
      visibleExportColumns,
      pushToast,
      profile,
      debouncedFilters,
    ],
  );

  const handleSave = useCallback(
    async (values: IssueCreateInput | IssueUpdateInput, editingId?: string) => {
      try {
        if (editingId) {
          await update(editingId, values as IssueUpdateInput);
          pushToast("success", "Changes saved");
        } else {
          await create(values as IssueCreateInput);
          const reported = (values as IssueCreateInput).jordanReported;
          pushToast("success", reported ? "Visit saved. It is in Monitoring for 30 days." : "Visit saved as Resolved. You can edit it for 24 hours.");
        }
        closeModal();
      } catch (e) {
        if (e instanceof VehicleConfirmationError) throw e;
        return toUserMessage(e, "The record could not be saved. Try again.");
      }
      return null;
    },
    [create, update, pushToast, closeModal],
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    try {
      await remove(deleteTarget.id);
      pushToast("success", "Issue moved to Recycle Bin");
      setDeleteTarget(null);
      if (safePage > 1) setPage(safePage);
    } catch (e) {
      pushToast("error", toUserMessage(e, "Delete failed"));
    }
  }, [deleteTarget, remove, pushToast, safePage]);

  const handleConfirmBulkDelete = useCallback(async () => {
    try {
      const ids = [...selectedIds];
      await removeMany(ids);
      pushToast("success", `Moved ${ids.length} issues to Recycle Bin`);
      setBulkDeleteOpen(false);
      if (safePage > 1) setPage(safePage);
    } catch (e) {
      pushToast("error", toUserMessage(e, "Bulk delete failed"));
    }
  }, [selectedIds, removeMany, pushToast, safePage]);

  // The list is the newest copy; a visit opened from a device's history may not be on this page.
  const shownIssue = (viewIssue && items.find((item) => item.id === viewIssue.id)) || viewIssue;

  const handleLifecycleChange = useCallback(
    async (message: string) => {
      pushToast("success", message);
      if (viewIssue) {
        const [fresh] = await fetchIssuesForSelectedExport([viewIssue.id]).catch(() => []);
        if (fresh) setViewIssue((open) => (open?.id === fresh.id ? fresh : open));
      }
      await refetch();
    },
    [pushToast, refetch, viewIssue],
  );

  const deleteLabel = deleteTarget
    ? [deleteTarget.issueType, deleteTarget.deviceImei, deleteTarget.vehicleNumber].filter(Boolean).join(" · ") ||
      deleteTarget.description ||
      "this issue"
    : "";

  return (
    <div className="space-y-4">
      <PageHeader
        title="Issues"
        description="One record per maintenance visit, with the device's readings from that visit."
        actions={
          <Button onClick={openCreate}>
            <Icon name="plus" className="h-4 w-4" />
            Add issue
          </Button>
        }
      />

      <IssueKpiCards unknown={!!error && items.length === 0} kpis={kpis} loading={loading && items.length === 0} filtered={filtered} />

      {error ? (
        <Alert
          title={items.length > 0 ? "The list may be out of date" : "Issues could not be loaded"}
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
        <VisitStatusTabs value={filters.visitStatus} onChange={(visitStatus) => handleFilterChange({ ...filters, visitStatus })} />
        <IssueFilters
          value={filters}
          onChange={handleFilterChange}
          resetState={initialFilterState}
          columns={ISSUES_COLUMN_OPTIONS}
          visibleKeys={visibleKeys}
          columnOrder={columnOrder}
          onToggleColumn={toggleColumn}
          onReorderColumns={reorderColumns}
          onShowAllColumns={showAllColumns}
          onHideAllColumns={hideAllColumns}
          onShowEssentialColumns={() => showOnlyColumns(ESSENTIAL_ISSUE_COLUMNS)}
          onResetColumns={resetColumns}
          onResetColumnOrder={resetColumnOrder}
          isColumnLocked={isLocked}
          actions={
            <IssuesToolbar
              onExport={handleExport}
              selectedCount={selectedIds.length}
              onBulkDelete={() => setBulkDeleteOpen(true)}
              filteredExportDisabled={loading || total === 0}
              exporting={exporting}
              canDelete={isAdmin}
            />
          }
        />

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-t border-line">
          <IssuesDashboardTable
            items={items}
            loading={loading}
            visibleKeys={visibleKeys}
            columnOrder={columnOrder}
            visibilityKey={visibilityKey}
            sort={sort}
            page={safePage}
            pageSize={pageSize}
            rowSelection={rowSelection}
            onRowSelectionChange={setRowSelection}
            onSortChange={handleSortChange}
            onColumnOrderChange={reorderColumns}
            onView={setViewIssue}
            onEdit={openEdit}
            onDelete={setDeleteTarget}
            onCopy={handleCopyRow}
            canDelete={isAdmin}
            emptyTitle={error ? "Nothing to show yet" : filtered ? "No issues match these filters" : "No issues yet"}
            emptyDescription={
              error
                ? "Your records are safe. Try again in a moment."
                : filtered
                  ? "Remove a filter or widen the date range to see more."
                  : "Records appear here as soon as someone adds one."
            }
            emptyAction={
              error ? undefined : filtered ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  Show all issues
                </Button>
              ) : undefined
            }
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

      <IssueViewDrawer
        open={!!viewIssue}
        issue={shownIssue}
        refusal={shownIssue ? editRefusal(shownIssue, { isAdmin, userId: profile?.id }) : null}
        onChanged={handleLifecycleChange}
        onOpenVisit={setViewIssue}
        onClose={() => setViewIssue(null)}
        onEdit={openEdit}
        onCopy={handleCopyRow}
      />

      <IssueModal
        key={modalMode === "edit" && editingIssue ? editingIssue.id : modalMode}
        open={modalMode !== "closed"}
        issue={modalMode === "edit" ? editingIssue : null}
        onClose={closeModal}
        onSave={handleSave}
      />

      {isAdmin ? (
        <DeleteConfirmModal
          open={!!deleteTarget}
          title="Move issue to Recycle Bin?"
          description={
            deleteTarget
              ? `Move “${deleteLabel}” to the Recycle Bin? You can restore it for 30 days.`
              : ""
          }
          confirmLabel="Move to Recycle Bin"
          busyLabel="Moving…"
          onClose={() => setDeleteTarget(null)}
          onConfirm={handleConfirmDelete}
        />
      ) : null}

      {isAdmin ? (
        <DeleteConfirmModal
          open={bulkDeleteOpen}
          title={`Move ${selectedIds.length} issues to Recycle Bin?`}
          description="Selected issues will be moved to Recycle Bin and can be restored for 30 days."
          confirmLabel="Move to Recycle Bin"
          busyLabel="Moving…"
          onClose={() => setBulkDeleteOpen(false)}
          onConfirm={handleConfirmBulkDelete}
        />
      ) : null}

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
