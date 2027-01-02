"use client";

import { Button } from "@/components/ui/button";

type RecycleBinToolbarProps = {
  selectedCount: number;
  onBulkRestore: () => void;
  onBulkPermanentDelete: () => void;
};

export function RecycleBinToolbar({
  selectedCount,
  onBulkRestore,
  onBulkPermanentDelete,
}: RecycleBinToolbarProps) {
  if (selectedCount === 0) return null;
  return (
    <>
      <Button variant="secondary" size="sm" onClick={onBulkRestore}>
        Restore {selectedCount} selected
      </Button>
      <Button variant="destructive" size="sm" onClick={onBulkPermanentDelete}>
        Delete {selectedCount} permanently
      </Button>
    </>
  );
}
