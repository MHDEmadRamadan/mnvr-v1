"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/icon";
import { Button } from "@/components/ui/button";
import type { IssueExportFormat, IssueExportScope } from "@/lib/issues/export-pipeline";

type IssuesToolbarProps = {
  onExport: (scope: IssueExportScope, format: IssueExportFormat) => void;
  selectedCount: number;
  onBulkDelete: () => void;
  /** No filtered rows available to export. */
  filteredExportDisabled?: boolean;
  exporting?: boolean;
  canDelete?: boolean;
};

export function IssuesToolbar({
  onExport,
  selectedCount,
  onBulkDelete,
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
    <>
        {canDelete && selectedCount > 0 ? (
          <Button variant="destructive" size="sm" onClick={onBulkDelete}>
            Delete {selectedCount} selected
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
            <Icon name="down" className="h-4 w-4" />
          </Button>

          {open ? (
            <div
              role="menu"
              className="absolute right-0 z-40 mt-2 w-72 max-sm:fixed max-sm:inset-x-3 max-sm:bottom-3 max-sm:mt-0 max-sm:w-auto overflow-hidden rounded-lg border border-line bg-surface py-1 shadow-xl"
            >
              <div className="border-b border-line px-3 py-2">
                <p className="text-xs font-medium text-ink-muted">
                  Selected rows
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

              <div className="my-1 border-t border-line" />

              <div className="px-3 py-2">
                <p className="text-xs font-medium text-ink-muted">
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
    </>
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
          ? "cursor-not-allowed text-ink-faint"
          : "text-ink hover:bg-subtle",
      ].join(" ")}
    >
      {label}
    </button>
  );
}
