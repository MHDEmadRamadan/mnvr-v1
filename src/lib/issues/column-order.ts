/**
 * Single source of truth helpers for Issues table column order.
 * Column definitions → user order → resolved visible order → table / CSV / XLSX.
 */

import type { DataTableColumn, DataTableColumnGroup } from "@/components/data-table/types";

/** Drop unknowns/duplicates; append any new column ids in default (allIds) order. */
export function sanitizeColumnOrder(saved: unknown, allIds: string[]): string[] {
  const allowed = new Set(allIds);
  const seen = new Set<string>();
  const result: string[] = [];

  if (Array.isArray(saved)) {
    for (const id of saved) {
      if (typeof id !== "string" || !allowed.has(id) || seen.has(id)) continue;
      seen.add(id);
      result.push(id);
    }
  }

  for (const id of allIds) {
    if (!seen.has(id)) result.push(id);
  }

  return result;
}

/** Membership-only visibility list; always includes locked ids that exist in allIds. */
export function sanitizeVisibleIds(
  saved: unknown,
  allIds: string[],
  lockedIds: ReadonlySet<string>,
): string[] {
  const allowed = new Set(allIds);
  const seen = new Set<string>();
  const result: string[] = [];

  if (Array.isArray(saved)) {
    for (const id of saved) {
      if (typeof id !== "string" || !allowed.has(id) || seen.has(id)) continue;
      seen.add(id);
      result.push(id);
    }
  }

  for (const id of lockedIds) {
    if (allowed.has(id) && !seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }

  if (result.length === 0) {
    return allIds.filter((id) => allowed.has(id));
  }

  return result;
}

/** Visible ids in the user's configured order (hidden ids stay in order but are omitted here). */
export function resolveVisibleOrderedIds(order: string[], visible: ReadonlySet<string>): string[] {
  return order.filter((id) => visible.has(id));
}

/** Resolve DataTable columns for table + export from the same ordered visible list. */
export function resolveVisibleOrderedColumns<T>(
  allColumns: DataTableColumn<T>[],
  order: string[],
  visible: ReadonlySet<string>,
): DataTableColumn<T>[] {
  const byId = new Map(allColumns.map((c) => [c.id, c]));
  const out: DataTableColumn<T>[] = [];
  for (const id of resolveVisibleOrderedIds(order, visible)) {
    const col = byId.get(id);
    if (col) out.push(col);
  }
  return out;
}

/**
 * Rebuild group header spans for a flat visible order.
 * Adjacent columns from the same logical group share a span; non-adjacent
 * reappearance of a group creates a new span (same approach as Excel export).
 */
export function buildOrderedVisibleGroups<T>(
  columnGroups: DataTableColumnGroup<T>[],
  orderedVisibleIds: string[],
): DataTableColumnGroup<T>[] {
  const byId = new Map<
    string,
    { column: DataTableColumn<T>; groupId: string; groupLabel: string }
  >();
  for (const g of columnGroups) {
    for (const c of g.columns) {
      byId.set(c.id, { column: c, groupId: g.id, groupLabel: g.label });
    }
  }

  const spans: DataTableColumnGroup<T>[] = [];
  for (const id of orderedVisibleIds) {
    const entry = byId.get(id);
    if (!entry) continue;
    const last = spans[spans.length - 1];
    if (last && last.label === entry.groupLabel) {
      last.columns.push(entry.column);
    } else {
      spans.push({
        id: `${entry.groupId}::${spans.length}`,
        label: entry.groupLabel,
        columns: [entry.column],
      });
    }
  }
  return spans;
}

/** Move `fromId` so it occupies the index currently held by `toId`. */
export function moveColumnId(order: string[], fromId: string, toId: string): string[] {
  if (fromId === toId) return order;
  const from = order.indexOf(fromId);
  const to = order.indexOf(toId);
  if (from < 0 || to < 0) return order;
  const next = [...order];
  next.splice(from, 1);
  next.splice(to, 0, fromId);
  return next;
}
