"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Checkbox } from "@/components/ui/checkbox";
import { dashboardInput } from "@/components/issues/dashboard-ui";

export type ColumnOption = {
  key: string;
  label: string;
  group: string;
  locked?: boolean;
};

type ColumnSelectorProps = {
  columns: ColumnOption[];
  visibleKeys: Set<string>;
  /** Full column order including hidden columns. */
  columnOrder: string[];
  onToggleColumn: (key: string) => void;
  onReorderColumns: (fromId: string, toId: string) => void;
  onShowAll: () => void;
  onHideAll: () => void;
  /** Shows a short set of the most used columns. */
  onShowEssential?: () => void;
  onResetVisibility: () => void;
  onResetColumnOrder: () => void;
  isColumnLocked?: (key: string) => boolean;
};

export function ColumnSelector({
  columns,
  visibleKeys,
  columnOrder,
  onToggleColumn,
  onReorderColumns,
  onShowAll,
  onHideAll,
  onShowEssential,
  onResetVisibility,
  onResetColumnOrder,
  isColumnLocked,
}: ColumnSelectorProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [draggingId, setDraggingId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const byKey = useMemo(() => new Map(columns.map((c) => [c.key, c])), [columns]);

  const visibleCount = columns.reduce((n, c) => (visibleKeys.has(c.key) ? n + 1 : n), 0);

  const orderedColumns = useMemo(() => {
    const q = search.trim().toLowerCase();
    const ordered = columnOrder
      .map((id) => byKey.get(id))
      .filter((c): c is ColumnOption => !!c);
    // Append any option missing from order (defensive).
    const seen = new Set(ordered.map((c) => c.key));
    for (const c of columns) {
      if (!seen.has(c.key)) ordered.push(c);
    }
    if (!q) return ordered;
    return ordered.filter(
      (c) => c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q),
    );
  }, [columnOrder, byKey, columns, search]);

  return (
    <div className="relative">
      <Button variant="secondary" size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        Columns
        <span className="text-ink-muted" suppressHydrationWarning>
          ({visibleCount})
        </span>
      </Button>

      {open ? (
        <>
          <button
            type="button"
            aria-label="Close columns menu"
            className="fixed inset-0 z-40"
            onClick={() => setOpen(false)}
          />
          <div
            className="absolute right-0 z-50 mt-2 flex max-h-[min(28rem,70vh)] w-80 max-sm:fixed max-sm:inset-x-3 max-sm:bottom-3 max-sm:mt-0 max-sm:w-auto flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 border-b border-line bg-surface p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">Columns</span>
                <Button variant="ghost" size="xs" onClick={() => setOpen(false)}>
                  Close
                </Button>
              </div>

              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search columns…"
                aria-label="Search columns"
                className={dashboardInput}
              />

              <div className="mt-2 flex flex-wrap gap-1">
                {onShowEssential ? (
                  <Button variant="outline" size="xs" onClick={onShowEssential}>
                    Essential only
                  </Button>
                ) : null}
                <Button variant="outline" size="xs" onClick={onShowAll}>
                  Show all
                </Button>
                <Button variant="outline" size="xs" onClick={onHideAll}>
                  Hide all
                </Button>
                <Button variant="outline" size="xs" onClick={onResetVisibility}>
                  Reset visibility
                </Button>
                <Button variant="outline" size="xs" onClick={onResetColumnOrder}>
                  Reset column order
                </Button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
              {orderedColumns.length === 0 ? (
                <p className="px-2 py-4 text-center text-sm text-ink-muted">No columns match</p>
              ) : (
                <ul className="space-y-0.5" role="list">
                  {orderedColumns.map((c) => {
                    const locked = isColumnLocked?.(c.key) ?? c.locked ?? false;
                    const checked = visibleKeys.has(c.key);
                    const isDragging = draggingId === c.key;
                    return (
                      <li key={c.key}>
                        <div
                          draggable
                          onDragStart={(e) => {
                            setDraggingId(c.key);
                            e.dataTransfer.setData("text/plain", c.key);
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          onDragEnd={() => setDraggingId(null)}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = "move";
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const fromId = e.dataTransfer.getData("text/plain") || draggingId;
                            if (fromId) onReorderColumns(fromId, c.key);
                            setDraggingId(null);
                          }}
                          className={[
                            "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                            isDragging ? "opacity-50" : "",
                            "hover:bg-subtle",
                          ].join(" ")}
                        >
                          <span
                            className="cursor-grab select-none text-ink-faint active:cursor-grabbing"
                            title="Drag to reorder"
                            aria-hidden
                          >
                            <Icon name="drag" className="h-4 w-4" />
                          </span>
                          <button
                            type="button"
                            disabled={locked}
                            onClick={() => {
                              if (!locked) onToggleColumn(c.key);
                            }}
                            className={[
                              "flex min-w-0 flex-1 items-center gap-2 text-left",
                              locked ? "cursor-default opacity-60" : "cursor-pointer",
                            ].join(" ")}
                          >
                            <Checkbox checked={checked} disabled={locked} readOnly tabIndex={-1} aria-hidden />
                            <span className="min-w-0 truncate text-ink">
                              {c.label}
                              {locked ? " · required" : ""}
                            </span>
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
