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
import { subscribeToIssueChanges } from "@/lib/issues/issues-realtime";

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong";
}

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

  // Tracks whether to skip the next realtime-triggered refresh (because a
  // local mutation already refreshed the list).
  const skipNextRealtimeRef = useRef(false);

  const applyResult = useCallback(
    (pageResult: Awaited<ReturnType<typeof fetchIssues>>, kpiData: IssueKpis) => {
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

  const applyError = useCallback((e: unknown) => {
    setError(toErrorMessage(e));
    setItems([]);
    setTotal(0);
    setSafePage(1);
    setTotalPages(1);
    setDbCounts(null);
    setKpis(EMPTY_KPIS);
  }, []);

  // Single fetch implementation used by both the effect and mutation callbacks.
  const doFetch = useCallback(
    async (showLoading: boolean) => {
      if (showLoading) setLoading(true);
      setError(null);
      try {
        const includeKpis = scope === "active";
        const [pageResult, kpiData] = await Promise.all([
          fetchIssues(queryParams),
          includeKpis ? fetchIssueKpis(queryParams.filters) : EMPTY_KPIS,
        ]);
        applyResult(pageResult, kpiData);
      } catch (e) {
        applyError(e);
      } finally {
        setLoading(false);
      }
    },
    [queryParams, scope, applyResult, applyError],
  );

  const doFetchRef = useRef(doFetch);
  useEffect(() => {
    doFetchRef.current = doFetch;
  }, [doFetch]);

  // Initial load + re-fetch on param changes (with cancellation).
  useEffect(() => {
    let cancelled = false;
    /* eslint-disable react-hooks/set-state-in-effect -- loading flag when query params change */
    setLoading(true);
    setError(null);

    void (async () => {
      try {
        const includeKpis = scope === "active";
        const [pageResult, kpiData] = await Promise.all([
          fetchIssues(queryParams),
          includeKpis ? fetchIssueKpis(queryParams.filters) : EMPTY_KPIS,
        ]);
        if (!cancelled) applyResult(pageResult, kpiData);
      } catch (e) {
        if (!cancelled) applyError(e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- paramsKey serializes all deps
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

      if (skipNextRealtimeRef.current) {
        skipNextRealtimeRef.current = false;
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
      if (removedIds) onRemovedIdsRef.current?.(removedIds);
      skipNextRealtimeRef.current = true;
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
