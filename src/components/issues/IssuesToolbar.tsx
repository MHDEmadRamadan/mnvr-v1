"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { IssueExportFormat, IssueExportScope } from "@/lib/issues/export-pipeline";

type IssuesToolbarProps = {
  onClearFilters: () => void;
  onExport: (scope: IssueExportScope, format: IssueExportFormat) => void;
  selectedCount: number;
  onBulkDelete: () => void;
  hasActiveFilters: boolean;
  /** No filtered rows available to export. */
  filteredExportDisabled?: boolean;
  exporting?: boolean;
  canDelete?: boolean;
};

export function IssuesToolbar({
  onClearFilters,
  onExport,
  selectedCount,
  onBulkDelete,
  hasActiveFilters,
  filteredExportDisabled,
  exporting,
  canDelete = false,
}: IssuesToolbarProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const hasSelection = selectedCount > 0;
  const selectedDisabled = !hasSelection || Boolean(exporting);
  const filteredDisabled = Boolean(filteredExportDisabled || exporting);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && rootRef.current && !rootRef.current.contains(target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const runExport = (scope: IssueExportScope, format: IssueExportFormat) => {
    setOpen(false);
    onExport(scope, format);
  };

  return (
    <div className="flex flex-col gap-3 border-b border-zinc-200/80 px-4 py-3 dark:border-zinc-800/80 sm:flex-row sm:items-center sm:justify-end">
      <div className="flex flex-wrap items-center gap-2">
        {canDelete && selectedCount > 0 ? (
          <Button variant="destructive" size="sm" onClick={onBulkDelete}>
            Delete {selectedCount} selected
          </Button>
        ) : null}

        {hasActiveFilters ? (
          <Button variant="outline" size="sm" onClick={onClearFilters}>
            Clear filters
          </Button>
        ) : null}

        <div className="relative" ref={rootRef}>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setOpen((value) => !value)}
            disabled={Boolean(exporting) || (filteredDisabled && selectedDisabled)}
            aria-expanded={open}
            aria-haspopup="menu"
          >
            {exporting ? "Exporting…" : "Export"}
            <span aria-hidden className="text-zinc-400">
              ▼
            </span>
          </Button>

          {open ? (
            <div
              role="menu"
              className="absolute right-0 z-40 mt-2 w-72 overflow-hidden rounded-xl border border-zinc-200 bg-white py-1 shadow-xl dark:border-zinc-800 dark:bg-zinc-950"
            >
              <div className="border-b border-zinc-100 px-3 py-2 dark:border-zinc-800">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Selection
                </p>
              </div>
              <ExportMenuItem
                disabled={selectedDisabled}
                label={
                  hasSelection
                    ? `Export Selected (${selectedCount}) to CSV`
                    : "Export Selected to CSV"
                }
                onClick={() => runExport("selected", "csv")}
              />
              <ExportMenuItem
                disabled={selectedDisabled}
                label={
                  hasSelection
                    ? `Export Selected (${selectedCount}) to Excel (.xlsx)`
                    : "Export Selected to Excel (.xlsx)"
                }
                onClick={() => runExport("selected", "xlsx")}
              />

              <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />

              <div className="px-3 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Filtered results
                </p>
              </div>
              <ExportMenuItem
                disabled={filteredDisabled}
                label="Export Filtered Results to CSV"
                onClick={() => runExport("filtered", "csv")}
              />
              <ExportMenuItem
                disabled={filteredDisabled}
                label="Export Filtered Results to Excel (.xlsx)"
                onClick={() => runExport("filtered", "xlsx")}
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function ExportMenuItem({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={[
        "flex w-full px-3 py-2 text-left text-sm transition-colors",
        disabled
          ? "cursor-not-allowed text-zinc-400 dark:text-zinc-600"
          : "text-zinc-800 hover:bg-zinc-50 dark:text-zinc-100 dark:hover:bg-zinc-900",
      ].join(" ")}
    >
      {label}
    </button>
  );
}
