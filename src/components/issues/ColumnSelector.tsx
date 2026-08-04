"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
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
  onResetVisibility,
  onResetColumnOrder,
  isColumnLocked,
}: ColumnSelectorProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [draggingId, setDraggingId] = useState<string | null>(null);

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
      <Button variant="secondary" size="sm" onClick={() => setOpen((o) => !o)}>
        Columns
        <span className="text-zinc-500 dark:text-zinc-400" suppressHydrationWarning>
          ({visibleCount})
        </span>
      </Button>

      {open ? (
        <>
          <button
            type="button"
            aria-label="Close columns menu"
            className="fixed inset-0 z-30"
            onClick={() => setOpen(false)}
          />
          <div
            className="absolute right-0 z-40 mt-2 flex max-h-[min(24rem,70vh)] w-80 flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-800 dark:bg-zinc-950"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 border-b border-zinc-200/80 bg-white p-3 dark:border-zinc-800/80 dark:bg-zinc-950">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">Columns</span>
                <Button variant="ghost" size="xs" onClick={() => setOpen(false)}>
                  Close
                </Button>
              </div>

              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search columns…"
                className={dashboardInput}
              />

              <div className="mt-2 flex flex-wrap gap-1">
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
                <p className="px-2 py-4 text-center text-sm text-zinc-500">No columns match</p>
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
                            "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm",
                            isDragging ? "opacity-50" : "",
                            "hover:bg-zinc-50 dark:hover:bg-zinc-900",
                          ].join(" ")}
                        >
                          <span
                            className="cursor-grab select-none text-zinc-400 active:cursor-grabbing dark:text-zinc-600"
                            title="Drag to reorder"
                            aria-hidden
                          >
                            ☰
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
                            <span className="min-w-0 truncate text-zinc-800 dark:text-zinc-100">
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
