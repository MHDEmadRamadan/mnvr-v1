"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  Issue,
  IssueCreateInput,
  IssueKpis,
  IssueListScope,
  IssueQueryParams,
  IssueUpdateInput,
} from "@/types/issue";
import { useAuth } from "@/contexts/AuthContext";
import {
  createIssue as apiCreate,
  deleteIssue as apiDelete,
  deleteIssues as apiDeleteMany,
  fetchIssueKpis,
  fetchIssues,
  permanentlyDeleteIssue as apiPermanentDelete,
  permanentlyDeleteIssues as apiPermanentDeleteMany,
  restoreIssue as apiRestore,
  restoreIssues as apiRestoreMany,
  updateIssue as apiUpdate,
  type IssuesDbCounts,
} from "@/lib/issues-api";
import { toUserMessage } from "@/lib/user-error";
import { subscribeToIssueChanges } from "@/lib/issues/issues-realtime";

const EMPTY_KPIS: IssueKpis = { total: 0, uniqueIssues: 0, issuesThisMonth: 0 };

export type UseIssuesOptions = {
  scope?: IssueListScope;
  onRemovedIds?: (ids: string[]) => void;
};

function shouldRemoveFromList(
  scope: IssueListScope,
  event: "UPDATE" | "DELETE",
  deletedAt: string | null | undefined,
): boolean {
  if (event === "DELETE") return true;
  const isDeleted = deletedAt != null && deletedAt !== "";
  if (scope === "active") return isDeleted;
  return !isDeleted;
}

export function useIssues(params: IssueQueryParams, options?: UseIssuesOptions) {
  const scope = options?.scope ?? params.scope ?? "active";
  const { isAuthenticated } = useAuth();
  const onRemovedIdsRef = useRef(options?.onRemovedIds);
  useEffect(() => {
    onRemovedIdsRef.current = options?.onRemovedIds;
  }, [options?.onRemovedIds]);

  const [items, setItems] = useState<Issue[]>([]);
  const [total, setTotal] = useState(0);
  const [safePage, setSafePage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [kpis, setKpis] = useState<IssueKpis>(EMPTY_KPIS);
  const [dbCounts, setDbCounts] = useState<IssuesDbCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const queryParams = useMemo(
    () => ({ ...params, scope }),
    [params, scope],
  );

  const paramsKey = useMemo(
    () =>
      JSON.stringify({
        filters: queryParams.filters,
        page: queryParams.page,
        pageSize: queryParams.pageSize,
        sort: queryParams.sort,
        scope: queryParams.scope,
      }),
    [queryParams.filters, queryParams.page, queryParams.pageSize, queryParams.sort, queryParams.scope],
  );

  // Ignore stale in-flight list/KPI responses (filter changes, mutate, realtime).
  const fetchGen = useRef(0);
  // Skip realtime refetches shortly after a local mutation already refreshed.
  const skipRealtimeUntilRef = useRef(0);

  // The query whose rows are on screen. A failed request may keep them only if it asked for the same thing.
  const shownKeyRef = useRef<string | null>(null);

  const applyResult = useCallback(
    (key: string, pageResult: Awaited<ReturnType<typeof fetchIssues>>, kpiData: IssueKpis) => {
      shownKeyRef.current = key;
      setItems(pageResult.items);
      setTotal(pageResult.total);
      setSafePage(pageResult.safePage);
      setTotalPages(pageResult.totalPages);
      setDbCounts(pageResult.dbCounts ?? null);
      setKpis(kpiData);
      setError(null);
    },
    [],
  );

  /** A failed refresh of the same query keeps the rows on screen; a failed new query has nothing right to show. */
  const applyError = useCallback((e: unknown, keepRows: boolean) => {
    setError(toUserMessage(e, "The list could not be loaded. Try again."));
    if (keepRows) return;
    shownKeyRef.current = null;
    setItems([]);
    setTotal(0);
    setSafePage(1);
    setTotalPages(1);
    setDbCounts(null);
    setKpis(EMPTY_KPIS);
  }, []);

  const doFetch = useCallback(
    async (showLoading: boolean) => {
      const gen = ++fetchGen.current;
      if (showLoading) setLoading(true);
      setError(null);
      try {
        const includeKpis = scope === "active";
        const [pageResult, kpiData] = await Promise.all([
          fetchIssues(queryParams),
          includeKpis ? fetchIssueKpis(queryParams.filters) : EMPTY_KPIS,
        ]);
        if (gen !== fetchGen.current) return;
        applyResult(paramsKey, pageResult, kpiData);
      } catch (e) {
        if (gen !== fetchGen.current) return;
        applyError(e, shownKeyRef.current === paramsKey);
      } finally {
        if (gen === fetchGen.current) setLoading(false);
      }
    },
    [queryParams, paramsKey, scope, applyResult, applyError],
  );

  const doFetchRef = useRef(doFetch);
  useEffect(() => {
    doFetchRef.current = doFetch;
  }, [doFetch]);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- list fetch on query param change */
    void doFetch(true);
    /* eslint-enable react-hooks/set-state-in-effect */
    // eslint-disable-next-line react-hooks/exhaustive-deps -- paramsKey serializes query identity
  }, [paramsKey]);

  const scopeRef = useRef(scope);
  useEffect(() => {
    scopeRef.current = scope;
  }, [scope]);

  // Realtime subscription — skips refetch when a local mutation already refreshed.
  useEffect(() => {
    if (!isAuthenticated) return;

    return subscribeToIssueChanges((event, meta) => {
      if (meta?.id) {
        if (event === "DELETE" && shouldRemoveFromList(scopeRef.current, "DELETE", null)) {
          onRemovedIdsRef.current?.([meta.id]);
        } else if (
          event === "UPDATE" &&
          shouldRemoveFromList(scopeRef.current, "UPDATE", meta.deletedAt)
        ) {
          onRemovedIdsRef.current?.([meta.id]);
        }
      }

      if (Date.now() < skipRealtimeUntilRef.current) {
        return;
      }
      void doFetchRef.current(false);
    });
  }, [isAuthenticated]);

  // Mutation helper: perform API call, skip next realtime event, refresh list.
  const mutate = useCallback(
    async <T>(
      fn: () => Promise<T>,
      removedIds?: string[],
    ): Promise<T> => {
      const result = await fn();
      if (removedIds) {
        onRemovedIdsRef.current?.(removedIds);
        // Take them off the screen now: if the refresh below fails, their buttons must not stay.
        const gone = new Set(removedIds);
        setItems((rows) => rows.filter((row) => !gone.has(row.id)));
        setTotal((n) => Math.max(0, n - gone.size));
      }
      skipRealtimeUntilRef.current = Date.now() + 1500;
      await doFetchRef.current(false);
      return result;
    },
    [],
  );

  const create = useCallback(
    (input: IssueCreateInput) => mutate(() => apiCreate(input)),
    [mutate],
  );

  const update = useCallback(
    (id: string, patch: IssueUpdateInput) => mutate(() => apiUpdate(id, patch)),
    [mutate],
  );

  const remove = useCallback(
    (id: string) => mutate(() => apiDelete(id), [id]),
    [mutate],
  );

  const removeMany = useCallback(
    (ids: string[]) => ids.length === 0 ? Promise.resolve(undefined) : mutate(() => apiDeleteMany(ids), ids),
    [mutate],
  );

  const restore = useCallback(
    (id: string) => mutate(() => apiRestore(id), [id]),
    [mutate],
  );

  const restoreMany = useCallback(
    (ids: string[]) => ids.length === 0 ? Promise.resolve(undefined) : mutate(() => apiRestoreMany(ids), ids),
    [mutate],
  );

  const permanentDelete = useCallback(
    (id: string) => mutate(() => apiPermanentDelete(id), [id]),
    [mutate],
  );

  const permanentDeleteMany = useCallback(
    (ids: string[]) => ids.length === 0 ? Promise.resolve(undefined) : mutate(() => apiPermanentDeleteMany(ids), ids),
    [mutate],
  );

  const refetch = useCallback(() => doFetchRef.current(true), []);

  return useMemo(
    () => ({
      items,
      total,
      totalPages,
      safePage,
      kpis,
      dbCounts,
      loading,
      error,
      refetch,
      create,
      update,
      remove,
      removeMany,
      restore,
      restoreMany,
      permanentDelete,
      permanentDeleteMany,
    }),
    [
      items, total, totalPages, safePage, kpis, dbCounts, loading, error,
      refetch, create, update, remove, removeMany,
      restore, restoreMany, permanentDelete, permanentDeleteMany,
    ],
  );
}
