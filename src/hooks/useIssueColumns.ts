"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { LOCKED_COLUMN_KEYS } from "@/lib/issue-row-utils";
import {
  moveColumnId,
  sanitizeColumnOrder,
  sanitizeVisibleIds,
} from "@/lib/issues/column-order";

const STORAGE_KEY = "mnvr-issues-column-prefs-v8";
const LEGACY_VISIBILITY_KEY = "mnvr-issues-visible-columns-v7";
const COLUMNS_EVENT = "mnvr-issues-columns-change";

export type IssueColumnPrefs = {
  v: 8;
  /** Full column id order (includes hidden columns). */
  order: string[];
  /** Visible column ids (membership only). */
  visible: string[];
};

function mergeLockedVisible(keys: string[], allIds: string[]): string[] {
  return sanitizeVisibleIds(keys, allIds, LOCKED_COLUMN_KEYS);
}

function defaultPrefs(allIds: string[]): IssueColumnPrefs {
  return {
    v: 8,
    order: sanitizeColumnOrder(allIds, allIds),
    visible: mergeLockedVisible(allIds, allIds),
  };
}

function loadPrefs(allIds: string[]): IssueColumnPrefs {
  const defaults = defaultPrefs(allIds);
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        if (obj.v === 8) {
          return {
            v: 8,
            order: sanitizeColumnOrder(obj.order, allIds),
            visible: sanitizeVisibleIds(obj.visible, allIds, LOCKED_COLUMN_KEYS),
          };
        }
      }
    }

    // Migrate v7 visibility-only array → keep default order, restore visibility.
    const legacy = localStorage.getItem(LEGACY_VISIBILITY_KEY);
    if (legacy) {
      const parsed = JSON.parse(legacy) as unknown;
      return {
        v: 8,
        order: defaults.order,
        visible: sanitizeVisibleIds(parsed, allIds, LOCKED_COLUMN_KEYS),
      };
    }
  } catch {
    // ignore corrupt / private mode
  }
  return defaults;
}

function persistPrefs(prefs: IssueColumnPrefs) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore quota / private mode
  }
  window.dispatchEvent(new CustomEvent(COLUMNS_EVENT, { detail: { source: "local" } }));
}

function serializePrefs(prefs: IssueColumnPrefs): string {
  // Sort visible for a stable membership fingerprint; order stays user-defined.
  return JSON.stringify({
    v: 8,
    order: prefs.order,
    visible: [...prefs.visible].sort(),
  });
}

function parseSerializedPrefs(serialized: string, allIds: string[]): IssueColumnPrefs {
  try {
    const parsed = JSON.parse(serialized) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      return {
        v: 8,
        order: sanitizeColumnOrder(obj.order, allIds),
        visible: sanitizeVisibleIds(obj.visible, allIds, LOCKED_COLUMN_KEYS),
      };
    }
  } catch {
    // fall through
  }
  return defaultPrefs(allIds);
}

function subscribe(onStoreChange: () => void) {
  const handler = () => onStoreChange();
  window.addEventListener(COLUMNS_EVENT, handler);
  window.addEventListener("storage", handler);
  return () => {
    window.removeEventListener(COLUMNS_EVENT, handler);
    window.removeEventListener("storage", handler);
  };
}

/**
 * Column visibility + order with SSR-safe hydration.
 *
 * useSyncExternalStore: getServerSnapshot (defaults) during SSR/hydration,
 * then getSnapshot (localStorage) after hydration.
 */
export function useIssueColumns(allKeys: string[]) {
  const defaults = useMemo(() => defaultPrefs(allKeys), [allKeys]);
  const serverSnapshot = useMemo(() => serializePrefs(defaults), [defaults]);

  const serialized = useSyncExternalStore(
    subscribe,
    () => serializePrefs(loadPrefs(allKeys)),
    () => serverSnapshot,
  );

  const prefs = useMemo(() => parseSerializedPrefs(serialized, allKeys), [serialized, allKeys]);
  const columnOrder = prefs.order;
  const visibleKeys = useMemo(() => new Set(prefs.visible), [prefs.visible]);
  /** Remount/recompute fingerprint for visibility + order. */
  const visibilityKey = serialized;

  const columnsHydrated = serialized !== serverSnapshot;

  const commitPrefs = useCallback(
    (next: { order?: string[]; visible?: string[] }) => {
      const order = sanitizeColumnOrder(next.order ?? columnOrder, allKeys);
      const visible = mergeLockedVisible(next.visible ?? [...visibleKeys], allKeys);
      persistPrefs({ v: 8, order, visible });
    },
    [allKeys, columnOrder, visibleKeys],
  );

  const toggleColumn = useCallback(
    (key: string) => {
      if (LOCKED_COLUMN_KEYS.has(key)) return;
      const next = new Set(visibleKeys);
      if (next.has(key)) {
        const unlocked = [...next].filter((k) => !LOCKED_COLUMN_KEYS.has(k));
        if (unlocked.length <= 1 && unlocked[0] === key) return;
        next.delete(key);
      } else {
        next.add(key);
      }
      commitPrefs({ visible: [...next] });
    },
    [visibleKeys, commitPrefs],
  );

  const reorderColumns = useCallback(
    (fromId: string, toId: string) => {
      commitPrefs({ order: moveColumnId(columnOrder, fromId, toId) });
    },
    [columnOrder, commitPrefs],
  );

  const resetColumns = useCallback(() => {
    commitPrefs({ visible: defaults.visible });
  }, [commitPrefs, defaults.visible]);

  const resetColumnOrder = useCallback(() => {
    commitPrefs({ order: defaults.order });
  }, [commitPrefs, defaults.order]);

  const showAllColumns = useCallback(() => {
    commitPrefs({ visible: allKeys });
  }, [commitPrefs, allKeys]);

  const hideAllColumns = useCallback(() => {
    commitPrefs({ visible: [...LOCKED_COLUMN_KEYS] });
  }, [commitPrefs]);

  const isLocked = useCallback((key: string) => LOCKED_COLUMN_KEYS.has(key), []);

  return {
    visibleKeys,
    columnOrder,
    visibilityKey,
    columnsHydrated,
    toggleColumn,
    reorderColumns,
    resetColumns,
    resetColumnOrder,
    showAllColumns,
    hideAllColumns,
    isLocked,
  };
}
