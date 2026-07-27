"use client";

import { Button } from "@/components/ui/button";

type RecycleBinToolbarProps = {
  selectedCount: number;
  onClearFilters: () => void;
  onBulkRestore: () => void;
  onBulkPermanentDelete: () => void;
  hasActiveFilters: boolean;
};

export function RecycleBinToolbar({
  selectedCount,
  onClearFilters,
  onBulkRestore,
  onBulkPermanentDelete,
  hasActiveFilters,
}: RecycleBinToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200/80 px-4 py-3 dark:border-zinc-800/80">
      <div className="flex flex-wrap items-center gap-2">
        {hasActiveFilters ? (
          <Button variant="secondary" size="sm" onClick={onClearFilters}>
            Clear filters
          </Button>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {selectedCount > 0 ? (
          <>
            <Button variant="secondary" size="sm" onClick={onBulkRestore}>
              Restore {selectedCount} selected
            </Button>
            <Button variant="destructive" size="sm" onClick={onBulkPermanentDelete}>
              Delete {selectedCount} permanently
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );
}
