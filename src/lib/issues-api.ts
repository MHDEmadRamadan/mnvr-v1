/**
 * Issue data access — server-paginated via page_filtered_issues RPC + enriched select.
 */

import type {
  Issue,
  IssueCreateInput,
  IssueKpis,
  IssueListResult,
  IssueListScope,
  IssueQueryFilters,
  IssueQueryParams,
  IssueSort,
  IssueUpdateInput,
} from "@/types/issue";
import { getSupabaseClient } from "@/lib/supabase";
import { mapIssueFromRow, type IssueRowWithRelations } from "@/lib/issues-mapper";
import { createMaintenanceRecord, updateMaintenanceRecord } from "@/lib/maintenance-record-api";
import { computeTotalPages, clampPage } from "@/lib/issues/pipeline";
import { logIssuesFetch } from "@/lib/issues-debug";
import {
  ISSUES_ENRICHED_SELECT,
  ISSUES_FETCH_CHUNK,
  ISSUES_MAX_EXPORT_ROWS,
} from "@/lib/issues-query";
import {
  issueQueryFiltersToRpcPayload,
  resolveFilterSort,
} from "@/lib/issues/filter-rpc";

export type IssuesDbCounts = {
  issueRecords: number;
};

export type IssuePageResult = IssueListResult & {
  safePage: number;
  totalPages: number;
  dbCounts?: IssuesDbCounts;
};

type PageRow = { id: string; total_count: number | string };

async function pageFilteredIssueIds(
  filters: IssueQueryFilters,
  limit: number,
  offset: number,
  sort: IssueSort,
  extras?: { criticalOnly?: boolean; recycleBinOnly?: boolean },
): Promise<{ ids: string[]; total: number }> {
  const supabase = getSupabaseClient();
  const { sortKey, ascending } = resolveFilterSort(sort);
  const payload = issueQueryFiltersToRpcPayload(filters, extras);

  const { data, error } = await supabase.rpc("page_filtered_issues", {
    p_filters: payload,
    p_limit: limit,
    p_offset: offset,
    p_sort_key: sortKey,
    p_sort_asc: ascending,
  });

  if (error) throw new Error(error.message, { cause: error });

  const rows = (data ?? []) as PageRow[];
  const total = rows.length > 0 ? Number(rows[0].total_count) : 0;
  return { ids: rows.map((r) => r.id), total };
}

async function fetchIssuesByIds(ids: string[]): Promise<Issue[]> {
  if (ids.length === 0) return [];
  const supabase = getSupabaseClient();
  const uniqueIds = [...new Set(ids)];
  const byId = new Map<string, Issue>();

  for (let i = 0; i < uniqueIds.length; i += ISSUES_FETCH_CHUNK) {
    const chunk = uniqueIds.slice(i, i + ISSUES_FETCH_CHUNK);
    const { data, error } = await supabase.from("issues").select(ISSUES_ENRICHED_SELECT).in("id", chunk);
    if (error) throw new Error(error.message, { cause: error });
    for (const row of ((data ?? []) as unknown as IssueRowWithRelations[]).map(mapIssueFromRow)) {
      byId.set(row.id, row);
    }
  }

  // Preserve caller order; skip ids that no longer exist (deleted).
  return ids.map((id) => byId.get(id)).filter((row): row is Issue => Boolean(row));
}

/** Fetch selected issues by id (skips deleted / missing). Order follows `ids`. */
export async function fetchIssuesForSelectedExport(ids: string[]): Promise<Issue[]> {
  return fetchIssuesByIds(ids.slice(0, ISSUES_MAX_EXPORT_ROWS));
}

const DEVICE_VISITS_SHOWN = 10;

/** The newest other visits of a device. */
export async function fetchDeviceVisits(deviceId: string, exceptId: string): Promise<{ visits: Issue[]; total: number }> {
  const { data, error, count } = await getSupabaseClient()
    .from("issues")
    .select(ISSUES_ENRICHED_SELECT, { count: "exact" })
    .eq("device_id", deviceId)
    .neq("id", exceptId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(DEVICE_VISITS_SHOWN);
  if (error) throw new Error(error.message);
  const visits = ((data ?? []) as unknown as IssueRowWithRelations[]).map(mapIssueFromRow);
  return { visits, total: count ?? visits.length };
}

/** Server-paginated enriched issues list with exact total count (same filter engine). */
export async function fetchIssues(params: IssueQueryParams): Promise<IssuePageResult> {
  const pageSize = Math.max(1, params.pageSize);
  const requestedFrom = (Math.max(1, params.page) - 1) * pageSize;
  const scopeExtras = scopeToRpcExtras(params.scope);

  let page = await pageFilteredIssueIds(params.filters, pageSize, requestedFrom, params.sort, scopeExtras);
  // A page past the end returns no rows and so no total: ask again from the start to learn the real one.
  if (page.total === 0 && requestedFrom > 0) {
    page = await pageFilteredIssueIds(params.filters, pageSize, 0, params.sort, scopeExtras);
  }
  const total = page.total;
  const totalPages = computeTotalPages(total, pageSize);
  const safePage = clampPage(params.page, totalPages);

  if (total > 0 && safePage !== Math.max(1, params.page) && safePage > 1) {
    const from = (safePage - 1) * pageSize;
    page = await pageFilteredIssueIds(params.filters, pageSize, from, params.sort, scopeExtras);
  }

  const items = await fetchIssuesByIds(page.ids);

  logIssuesFetch({
    source: "issues-paginated",
    supabaseTotal: total,
    afterClientFilters: total,
    page: safePage,
    pageSize,
    rowsReturned: items.length,
    activeFilters: describeActiveFilters(params.filters),
  });

  return {
    items,
    total,
    safePage,
    totalPages,
    dbCounts: { issueRecords: total },
  };
}

/** Chunked server fetch for CSV export — same RPC filters as the list (active issues only). */
export async function fetchIssuesForExport(
  filters: IssueQueryFilters,
  sort: IssueSort,
): Promise<Issue[]> {
  const rows: Issue[] = [];
  let offset = 0;

  while (rows.length < ISSUES_MAX_EXPORT_ROWS) {
    const page = await pageFilteredIssueIds(filters, ISSUES_FETCH_CHUNK, offset, sort, {
      recycleBinOnly: false,
    });
    if (page.ids.length === 0) break;
    const batch = await fetchIssuesByIds(page.ids);
    rows.push(...batch);
    if (page.ids.length < ISSUES_FETCH_CHUNK) break;
    offset += ISSUES_FETCH_CHUNK;
  }

  return rows;
}

function describeActiveFilters(filters: IssueQueryFilters): Record<string, string> {
  const active: Record<string, string> = {};
  for (const [key, value] of Object.entries(issueQueryFiltersToRpcPayload(filters))) {
    active[key] = String(value);
  }
  return active;
}

export async function fetchIssueKpis(filters: IssueQueryFilters): Promise<IssueKpis> {
  const supabase = getSupabaseClient();
  const payload = issueQueryFiltersToRpcPayload(filters, { recycleBinOnly: false });

  const { data, error } = await supabase.rpc("issue_dashboard_kpis", { p_filters: payload });
  if (error) throw new Error(error.message, { cause: error });

  const row = Array.isArray(data) ? data[0] : data;
  const record = (row ?? {}) as {
    total?: number | string | null;
    unique_issues?: number | string | null;
    issues_this_month?: number | string | null;
  };

  return {
    total: Number(record.total ?? 0),
    uniqueIssues: Number(record.unique_issues ?? 0),
    issuesThisMonth: Number(record.issues_this_month ?? 0),
  };
}

export async function createIssue(input: IssueCreateInput): Promise<Issue> {
  return createMaintenanceRecord(input);
}

export async function updateIssue(id: string, patch: IssueUpdateInput): Promise<Issue> {
  return updateMaintenanceRecord({ ...patch, issueId: id });
}

export async function deleteIssues(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const supabase = getSupabaseClient();
  const uniqueIds = [...new Set(ids)];
  const { error } = await supabase.rpc("delete_maintenance_records", {
    p_issue_ids: uniqueIds,
  });
  if (error) throw new Error(error.message, { cause: error });
}

export async function deleteIssue(id: string): Promise<void> {
  await deleteIssues([id]);
}

export async function restoreIssues(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const supabase = getSupabaseClient();
  const uniqueIds = [...new Set(ids)];
  const { error } = await supabase.rpc("restore_maintenance_records", {
    p_issue_ids: uniqueIds,
  });
  if (error) throw new Error(error.message, { cause: error });
}

export async function restoreIssue(id: string): Promise<void> {
  await restoreIssues([id]);
}

export async function permanentlyDeleteIssues(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const supabase = getSupabaseClient();
  const uniqueIds = [...new Set(ids)];
  const { error } = await supabase.rpc("permanently_delete_maintenance_records", {
    p_issue_ids: uniqueIds,
  });
  if (error) throw new Error(error.message, { cause: error });
}

export async function permanentlyDeleteIssue(id: string): Promise<void> {
  await permanentlyDeleteIssues([id]);
}

function scopeToRpcExtras(scope: IssueListScope | undefined): { recycleBinOnly: boolean } {
  return { recycleBinOnly: scope === "recycleBin" };
}
