"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type RowSelectionState,
  type Table,
} from "@tanstack/react-table";
import type { DataTableColumn, DataTableColumnGroup, SortState } from "@/components/data-table/types";
import {
  ACTIONS_COLUMN_WIDTH,
  ACTIONS_INNER,
  HEADER_STICKY,
  STICKY_ACTIONS_HEADER,
  STICKY_SELECT_HEADER,
  TABLE_ELEMENT,
  TABLE_SCROLL_REGION,
  dataCellClass,
  getRowVariant,
  rowClass,
  stickyActionsCellClass,
  stickySelectCellClass,
} from "@/components/data-table/table-layout";
import {
  buildOrderedVisibleGroups,
  resolveVisibleOrderedIds,
} from "@/lib/issues/column-order";
import { Checkbox } from "@/components/ui/checkbox";
import { dashboardPanel } from "@/components/issues/dashboard-ui";

function SelectAllHeaderCheckbox<T>({ table }: { table: Table<T> }) {
  const ref = useRef<HTMLInputElement>(null);
  const allPageSelected = table.getIsAllPageRowsSelected();
  const somePageSelected = table.getIsSomePageRowsSelected();

  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = somePageSelected && !allPageSelected;
    }
  }, [somePageSelected, allPageSelected]);

  return (
    <Checkbox
      ref={ref}
      checked={allPageSelected}
      onChange={table.getToggleAllPageRowsSelectedHandler()}
      aria-label="Select all rows on this page"
    />
  );
}

export type DataTableProps<T> = {
  rows: T[];
  loading: boolean;
  columnGroups: DataTableColumnGroup<T>[];
  visibleColumnIds: Set<string>;
  /** Full column id order (includes hidden). Defaults to config/group order. */
  columnOrder?: string[];
  visibilityKey: string;
  sort: SortState;
  page: number;
  pageSize: number;
  rowKey: (row: T) => string;
  onSortChange: (next: SortState) => void;
  /** Optional header drag-and-drop reorder (select/actions stay fixed). */
  onColumnOrderChange?: (fromId: string, toId: string) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  renderActions?: (row: T) => React.ReactNode;
  skeletonRows?: number;
  enableSelection?: boolean;
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: (state: RowSelectionState) => void;
  embedded?: boolean;
  /** Shared native/row tooltip text for the entire row (e.g. Jordan report details). */
  getRowTitle?: (row: T) => string | undefined;
};

export function DataTable<T>({
  rows,
  loading,
  columnGroups,
  visibleColumnIds,
  columnOrder,
  visibilityKey,
  sort,
  page,
  pageSize,
  rowKey,
  onSortChange,
  onColumnOrderChange,
  emptyTitle = "No records found",
  emptyDescription = "Try adjusting filters or add a new record.",
  renderActions,
  skeletonRows,
  enableSelection = false,
  rowSelection = {},
  onRowSelectionChange,
  embedded = false,
  getRowTitle,
}: DataTableProps<T>) {
  // visibilityKey forces remount/recompute when Set identity is stable but order/membership changed.
  void visibilityKey;

  const [rowTip, setRowTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const [draggingColId, setDraggingColId] = useState<string | null>(null);

  const defaultOrder = useMemo(
    () => columnGroups.flatMap((g) => g.columns.map((c) => c.id)),
    [columnGroups],
  );

  const orderedVisibleIds = useMemo(
    () => resolveVisibleOrderedIds(columnOrder ?? defaultOrder, visibleColumnIds),
    [columnOrder, defaultOrder, visibleColumnIds],
  );

  const visibleGroups = useMemo(
    () => buildOrderedVisibleGroups(columnGroups, orderedVisibleIds),
    [columnGroups, orderedVisibleIds],
  );

  const visibleColumns = useMemo(() => visibleGroups.flatMap((g) => g.columns), [visibleGroups]);
  const rowOffset = (Math.max(1, page) - 1) * pageSize;
  const hasActions = !!renderActions;
  const skeletonCount = skeletonRows ?? pageSize;

  const tanstackColumns = useMemo((): ColumnDef<T>[] => {
    const defs: ColumnDef<T>[] = [];

    if (enableSelection) {
      defs.push({
        id: "_select",
        header: () => null,
        cell: ({ row }) => (
          <Checkbox
            checked={row.getIsSelected()}
            disabled={!row.getCanSelect()}
            onChange={row.getToggleSelectedHandler()}
            aria-label="Select row"
          />
        ),
        enableSorting: false,
        size: 44,
      });
    }

    for (const col of visibleColumns) {
      defs.push({
        id: col.id,
        accessorFn: (row) => col.sortValue?.(row as T) ?? col.id,
        header: col.label,
        cell: ({ row }) =>
          col.render(row.original, { rowIndex: rowOffset + row.index + 1, page, pageSize }),
        enableSorting: col.sortable !== false,
        meta: { className: col.className, config: col },
      });
    }

    return defs;
  }, [enableSelection, visibleColumns, rowOffset, page, pageSize]);

  // TanStack Table returns unstable function identities — expected with this library.
  // eslint-disable-next-line react-hooks/incompatible-library -- useReactTable is the supported API
  const table = useReactTable({
    data: rows,
    columns: tanstackColumns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => rowKey(row),
    enableRowSelection: enableSelection,
    onRowSelectionChange: (updater) => {
      if (!onRowSelectionChange) return;
      const next = typeof updater === "function" ? updater(rowSelection) : updater;
      onRowSelectionChange(next);
    },
    state: { rowSelection },
    manualSorting: true,
  });

  function toggleSort(colId: string, sortable: boolean) {
    if (!sortable) return;
    if (sort.key === colId) {
      onSortChange({ key: colId, direction: sort.direction === "asc" ? "desc" : "asc" });
    } else {
      onSortChange({ key: colId, direction: "asc" });
    }
  }

  const colSpanData = visibleColumns.length + (enableSelection ? 1 : 0);
  const shellClass = embedded
    ? "flex min-h-0 flex-1 flex-col"
    : `${dashboardPanel} flex flex-col overflow-hidden`;

  return (
    <div className={shellClass}>
      <div className={TABLE_SCROLL_REGION}>
        <table className={TABLE_ELEMENT}>
          <thead>
            <tr className={`${HEADER_STICKY} top-0`}>
              {enableSelection ? (
                <th
                  rowSpan={2}
                  className={`${STICKY_SELECT_HEADER} top-0 w-11 border-b border-zinc-200/80 px-2 py-3 dark:border-zinc-800`}
                >
                  <SelectAllHeaderCheckbox table={table} />
                </th>
              ) : null}
              {visibleGroups.map((group) => (
                <th
                  key={group.id}
                  colSpan={group.columns.length}
                  scope="colgroup"
                  className={`sticky top-0 z-30 border-b border-zinc-200/80 bg-zinc-50 px-3 py-2 text-center text-[10px] font-bold uppercase tracking-widest text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400`}
                >
                  {group.label}
                </th>
              ))}
              {hasActions ? (
                <th
                  rowSpan={2}
                  className={`${STICKY_ACTIONS_HEADER} ${ACTIONS_COLUMN_WIDTH} top-0 border-b px-2 py-3 text-right align-bottom text-[10px] font-bold uppercase tracking-widest text-zinc-500 dark:text-zinc-400`}
                >
                  Actions
                </th>
              ) : null}
            </tr>
            <tr className={`${HEADER_STICKY} top-8 shadow-sm`}>
              {table.getHeaderGroups()[0]?.headers
                .filter((h) => h.column.id !== "_select")
                .map((header) => {
                  const colId = header.column.id;
                  const config = header.column.columnDef.meta?.config as DataTableColumn<T> | undefined;
                  const active = sort.key === colId;
                  const sortable = header.column.getCanSort();
                  const canReorder = !!onColumnOrderChange;

                  return (
                    <th
                      key={colId}
                      scope="col"
                      draggable={canReorder}
                      onDragStart={
                        canReorder
                          ? (e) => {
                              setDraggingColId(colId);
                              e.dataTransfer.setData("text/plain", colId);
                              e.dataTransfer.effectAllowed = "move";
                            }
                          : undefined
                      }
                      onDragEnd={canReorder ? () => setDraggingColId(null) : undefined}
                      onDragOver={
                        canReorder
                          ? (e) => {
                              e.preventDefault();
                              e.dataTransfer.dropEffect = "move";
                            }
                          : undefined
                      }
                      onDrop={
                        canReorder
                          ? (e) => {
                              e.preventDefault();
                              const fromId = e.dataTransfer.getData("text/plain") || draggingColId;
                              if (fromId) onColumnOrderChange(fromId, colId);
                              setDraggingColId(null);
                            }
                          : undefined
                      }
                      className={`sticky top-8 z-30 border-b border-zinc-200/80 bg-zinc-50 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-400 ${config?.className ?? "min-w-[5rem]"} ${
                        canReorder ? "cursor-grab active:cursor-grabbing" : ""
                      } ${draggingColId === colId ? "opacity-50" : ""}`}
                    >
                      <div className="inline-flex items-center gap-1.5">
                        {canReorder ? (
                          <span
                            className="select-none text-zinc-400 dark:text-zinc-600"
                            aria-hidden
                            title="Drag to reorder"
                          >
                            ☰
                          </span>
                        ) : null}
                        {sortable ? (
                          <button
                            type="button"
                            onClick={() => toggleSort(colId, sortable)}
                            className="inline-flex items-center gap-1.5 transition-colors hover:text-zinc-900 dark:hover:text-zinc-100"
                          >
                            {flexRender(header.column.columnDef.header, header.getContext())}
                            <span
                              className={
                                active
                                  ? "text-zinc-900 dark:text-zinc-100"
                                  : "text-zinc-400 dark:text-zinc-600"
                              }
                            >
                              {active ? (sort.direction === "asc" ? "▲" : "▼") : "↕"}
                            </span>
                          </button>
                        ) : (
                          flexRender(header.column.columnDef.header, header.getContext())
                        )}
                      </div>
                    </th>
                  );
                })}
            </tr>
          </thead>

          <tbody>
            {loading ? (
              Array.from({ length: skeletonCount }).map((_, idx) => {
                const variant = getRowVariant(idx % 2 === 0, false);
                return (
                  <tr key={`sk-${idx}`} className={rowClass()}>
                    {enableSelection ? (
                      <td className={stickySelectCellClass(variant)}>
                        <div className="h-4 w-4 animate-pulse rounded bg-zinc-200 dark:bg-zinc-700" />
                      </td>
                    ) : null}
                    {visibleColumns.map((col) => (
                      <td key={col.id} className={dataCellClass(variant, col.className ?? "min-w-[5rem]")}>
                        <div className="h-4 max-w-[180px] animate-pulse rounded-md bg-zinc-200 dark:bg-zinc-700" />
                      </td>
                    ))}
                    {hasActions ? (
                      <td className={`${stickyActionsCellClass(variant)} ${ACTIONS_COLUMN_WIDTH}`}>
                        <div className={`${ACTIONS_INNER} opacity-40`}>
                          <div className="h-7 w-12 animate-pulse rounded-md bg-zinc-200 dark:bg-zinc-700" />
                          <div className="h-7 w-12 animate-pulse rounded-md bg-zinc-200 dark:bg-zinc-700" />
                        </div>
                      </td>
                    ) : null}
                  </tr>
                );
              })
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={colSpanData + (hasActions ? 1 : 0)} className="px-8 py-20 text-center">
                  <div className="mx-auto max-w-sm">
                    <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{emptyTitle}</p>
                    <p className="mt-1.5 text-sm text-zinc-500 dark:text-zinc-400">{emptyDescription}</p>
                  </div>
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row, idx) => {
                const variant = getRowVariant(idx % 2 === 0, row.getIsSelected());
                const tipText = getRowTitle?.(row.original);
                return (
                  <tr
                    key={row.id}
                    className={rowClass()}
                    onMouseEnter={
                      tipText
                        ? (e) => setRowTip({ text: tipText, x: e.clientX, y: e.clientY })
                        : undefined
                    }
                    onMouseMove={
                      tipText
                        ? (e) => setRowTip({ text: tipText, x: e.clientX, y: e.clientY })
                        : undefined
                    }
                    onMouseLeave={tipText ? () => setRowTip(null) : undefined}
                  >
                    {row.getVisibleCells().map((cell) => {
                      const isSelect = cell.column.id === "_select";
                      const config = cell.column.columnDef.meta?.config as DataTableColumn<T> | undefined;
                      return (
                        <td
                          key={cell.id}
                          className={
                            isSelect
                              ? stickySelectCellClass(variant)
                              : dataCellClass(variant, config?.className ?? "min-w-[5rem]")
                          }
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      );
                    })}
                    {hasActions ? (
                      <td className={`${stickyActionsCellClass(variant)} ${ACTIONS_COLUMN_WIDTH}`}>
                        {renderActions!(row.original)}
                      </td>
                    ) : null}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {rowTip ? (
        <div
          role="tooltip"
          className="pointer-events-none fixed z-[100] max-w-xs whitespace-pre-line rounded-md bg-zinc-900 px-2.5 py-1.5 text-xs leading-relaxed text-zinc-50 shadow-lg dark:bg-zinc-100 dark:text-zinc-900"
          style={{ left: rowTip.x + 12, top: rowTip.y + 14 }}
        >
          {rowTip.text}
        </div>
      ) : null}
    </div>
  );
}
