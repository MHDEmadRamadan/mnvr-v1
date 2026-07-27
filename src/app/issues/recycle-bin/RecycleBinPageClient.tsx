"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { RowSelectionState } from "@tanstack/react-table";
import type { Issue } from "@/types/issue";
import { useIssues } from "@/hooks/useIssues";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  defaultFilterState,
  filtersEqual,
  mergeFiltersIntoParams,
  parseFiltersFromParams,
  toIssueQueryFilters,
  type IssuesFilterState,
} from "@/lib/issue-filters";
import { hasActiveIssueFilters } from "@/lib/issue-filters-utils";
import { ISSUES_DEFAULT_PAGE_SIZE } from "@/lib/issues/pagination-config";
import { dashboardPanel } from "@/components/issues/dashboard-ui";
import { IssueFilters } from "@/components/IssueFilters";
import { RecycleBinToolbar } from "@/components/issues/RecycleBinToolbar";
import { RecycleBinTable } from "@/components/issues/RecycleBinTable";
import type { SortState } from "@/components/data-table/types";
import { IssuePagination } from "@/components/IssuePagination";
import { DeleteConfirmModal } from "@/components/DeleteConfirmModal";
import { Toasts, type Toast } from "@/components/Toasts";

export default function RecycleBinPageClient() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const skipUrlWriteRef = useRef(false);

  const [filters, setFilters] = useState<IssuesFilterState>(() =>
    parseFiltersFromParams(new URLSearchParams(searchParams.toString())),
  );
  const debouncedFilters = useDebouncedValue(filters, 300);

  useEffect(() => {
    const fromUrl = parseFiltersFromParams(new URLSearchParams(searchParams.toString()));
    setFilters((prev) => {
      if (filtersEqual(prev, fromUrl)) return prev;
      skipUrlWriteRef.current = true;
      return fromUrl;
    });
  }, [searchParams]);

  useEffect(() => {
    if (skipUrlWriteRef.current) {
      skipUrlWriteRef.current = false;
      return;
    }
    const next = mergeFiltersIntoParams(
      new URLSearchParams(searchParams.toString()),
      debouncedFilters,
    );
    const qs = next.toString();
    const target = qs ? `${pathname}?${qs}` : pathname;
    if (qs !== searchParams.toString()) {
      router.replace(target, { scroll: false });
    }
  }, [debouncedFilters, pathname, router, searchParams]);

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
    restore,
    restoreMany,
    permanentDelete,
    permanentDeleteMany,
  } = useIssues(queryParams, { scope: "recycleBin", onRemovedIds: deselectIds });

  const [restoreTarget, setRestoreTarget] = useState<Issue | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Issue | null>(null);
  const [bulkRestoreOpen, setBulkRestoreOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const selectedIds = useMemo(
    () => Object.keys(rowSelection).filter((id) => rowSelection[id]),
    [rowSelection],
  );

  const pushToast = useCallback((type: Toast["type"], message: string) => {
    const toast: Toast = { id: crypto.randomUUID(), type, message };
    setToasts((prev) => [toast, ...prev].slice(0, 3));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== toast.id));
    }, 2600);
  }, []);

  const handleFilterChange = useCallback((next: IssuesFilterState) => {
    setFilters(next);
    setPage(1);
    setRowSelection({});
  }, []);

  const handleSortChange = useCallback((next: SortState) => {
    setSort(next);
    setPage(1);
  }, []);

  const clearFilters = useCallback(() => {
    setFilters(defaultFilterState());
    setPage(1);
    setRowSelection({});
  }, []);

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
      pushToast("error", e instanceof Error ? e.message : "Restore failed");
    }
  }, [restoreTarget, restore, pushToast]);

  const handleConfirmBulkRestore = useCallback(async () => {
    try {
      const ids = [...selectedIds];
      await restoreMany(ids);
      pushToast("success", `Restored ${ids.length} issues`);
      setBulkRestoreOpen(false);
    } catch (e) {
      pushToast("error", e instanceof Error ? e.message : "Bulk restore failed");
    }
  }, [selectedIds, restoreMany, pushToast]);

  const handleConfirmPermanentDelete = useCallback(async () => {
    if (!deleteTarget) return;
    try {
      await permanentDelete(deleteTarget.id);
      pushToast("success", "Issue permanently deleted");
      setDeleteTarget(null);
    } catch (e) {
      pushToast("error", e instanceof Error ? e.message : "Permanent delete failed");
    }
  }, [deleteTarget, permanentDelete, pushToast]);

  const handleConfirmBulkPermanentDelete = useCallback(async () => {
    try {
      const ids = [...selectedIds];
      await permanentDeleteMany(ids);
      pushToast("success", `Permanently deleted ${ids.length} issues`);
      setBulkDeleteOpen(false);
    } catch (e) {
      pushToast("error", e instanceof Error ? e.message : "Bulk permanent delete failed");
    }
  }, [selectedIds, permanentDeleteMany, pushToast]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
            Recycle Bin
          </h1>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Soft-deleted issues — restore or permanently remove
          </p>
        </div>
        <Link
          href="/issues"
          className="text-sm font-medium text-zinc-600 underline-offset-2 hover:underline dark:text-zinc-300"
        >
          Back to Issues
        </Link>
      </header>

      <div className={`${dashboardPanel} flex flex-col overflow-hidden`}>
        <RecycleBinToolbar
          selectedCount={selectedIds.length}
          onClearFilters={clearFilters}
          onBulkRestore={() => setBulkRestoreOpen(true)}
          onBulkPermanentDelete={() => setBulkDeleteOpen(true)}
          hasActiveFilters={hasActiveIssueFilters(filters)}
        />

        <IssueFilters value={filters} onChange={handleFilterChange} />

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-t border-zinc-200/80 dark:border-zinc-800/80">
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

      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200"
        >
          {error}
        </div>
      ) : null}

      <DeleteConfirmModal
        open={!!restoreTarget}
        title="Restore issue?"
        description={
          restoreTarget
            ? `Restore “${issueLabel(restoreTarget)}” to the active Issues list?`
            : ""
        }
        confirmLabel="Restore"
        busyLabel="Restoring…"
        onClose={() => setRestoreTarget(null)}
        onConfirm={handleConfirmRestore}
      />

      <DeleteConfirmModal
        open={bulkRestoreOpen}
        title={`Restore ${selectedIds.length} issues?`}
        description="Selected issues will reappear on the Issues page."
        confirmLabel="Restore"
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

      <Toasts toasts={toasts} />
    </div>
  );
}
