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
  /** Active list (default) or recycle bin. */
  scope?: IssueListScope;
  /** Called when rows leave the current list (delete, restore, or scope change via realtime). */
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

  const loadPage = useCallback(async (showLoading: boolean) => {
    if (showLoading) setLoading(true);
    setError(null);
    try {
      const includeKpis = scope === "active";
      const pageResult = await fetchIssues(queryParams);
      const kpiData = includeKpis ? await fetchIssueKpis(queryParams.filters) : EMPTY_KPIS;
      setItems(pageResult.items);
      setTotal(pageResult.total);
      setSafePage(pageResult.safePage);
      setTotalPages(pageResult.totalPages);
      setDbCounts(pageResult.dbCounts ?? null);
      setKpis(kpiData);
    } catch (e) {
      setError(toErrorMessage(e));
      setItems([]);
      setTotal(0);
      setSafePage(1);
      setTotalPages(1);
      setDbCounts(null);
      setKpis(EMPTY_KPIS);
    } finally {
      setLoading(false);
    }
  }, [queryParams, scope]);

  const loadPageRef = useRef(loadPage);
  useEffect(() => {
    loadPageRef.current = loadPage;
  }, [loadPage]);

  useEffect(() => {
    let cancelled = false;
    /* eslint-disable react-hooks/set-state-in-effect -- loading flag when query params change */
    setLoading(true);
    setError(null);

    void (async () => {
      try {
        const includeKpis = scope === "active";
        const pageResult = await fetchIssues(queryParams);
        const kpiData = includeKpis ? await fetchIssueKpis(queryParams.filters) : EMPTY_KPIS;
        if (cancelled) return;
        setItems(pageResult.items);
        setTotal(pageResult.total);
        setSafePage(pageResult.safePage);
        setTotalPages(pageResult.totalPages);
        setDbCounts(pageResult.dbCounts ?? null);
        setKpis(kpiData);
        setError(null);
      } catch (e) {
        if (!cancelled) {
          setError(toErrorMessage(e));
          setItems([]);
          setTotal(0);
          setSafePage(1);
          setTotalPages(1);
          setDbCounts(null);
          setKpis(EMPTY_KPIS);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [paramsKey, queryParams, scope]);

  const scopeRef = useRef(scope);
  useEffect(() => {
    scopeRef.current = scope;
  }, [scope]);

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
      void loadPageRef.current(false);
    });
  }, [isAuthenticated]);

  const create = useCallback(
    async (input: IssueCreateInput) => {
      const created = await apiCreate(input);
      await loadPage(false);
      return created;
    },
    [loadPage],
  );

  const update = useCallback(
    async (id: string, patch: IssueUpdateInput) => {
      const saved = await apiUpdate(id, patch);
      setItems((prev) => prev.map((row) => (row.id === id ? saved : row)));
      return saved;
    },
    [],
  );

  const remove = useCallback(async (id: string) => {
    await apiDelete(id);
    onRemovedIdsRef.current?.([id]);
    await loadPage(false);
  }, [loadPage]);

  const removeMany = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    await apiDeleteMany(ids);
    onRemovedIdsRef.current?.(ids);
    await loadPage(false);
  }, [loadPage]);

  const restore = useCallback(async (id: string) => {
    await apiRestore(id);
    onRemovedIdsRef.current?.([id]);
    await loadPage(false);
  }, [loadPage]);

  const restoreMany = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    await apiRestoreMany(ids);
    onRemovedIdsRef.current?.(ids);
    await loadPage(false);
  }, [loadPage]);

  const permanentDelete = useCallback(async (id: string) => {
    await apiPermanentDelete(id);
    onRemovedIdsRef.current?.([id]);
    await loadPage(false);
  }, [loadPage]);

  const permanentDeleteMany = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    await apiPermanentDeleteMany(ids);
    onRemovedIdsRef.current?.(ids);
    await loadPage(false);
  }, [loadPage]);

  const refetch = useCallback(() => loadPage(true), [loadPage]);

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
    ],
  );
}
