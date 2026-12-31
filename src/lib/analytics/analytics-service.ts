import type { SupabaseClient } from "@supabase/supabase-js";
import type { Issue, IssueQueryFilters, IssueSort } from "@/types/issue";
import type { AnalyticsDrill, AnalyticsQueryResult, CommandCenterMetrics } from "@/types/analytics";
import { mapIssueFromRow, type IssueRowWithRelations } from "@/lib/issues-mapper";
import { ISSUES_ENRICHED_SELECT, ISSUES_FETCH_CHUNK, ISSUES_MAX_EXPORT_ROWS } from "@/lib/issues-query";
import { issueQueryFiltersToRpcPayload, resolveFilterSort } from "@/lib/issues/filter-rpc";
import { computeTotalPages, clampPage } from "@/lib/issues/pipeline";
import {
  buildPairRows,
  drillNeedsPostFilter,
  filterIssuesForDrill,
  filterPairRowsForDrill,
  paginateItems,
  scopeIssuesByCreatedById,
} from "@/lib/analytics/analytics-core";
import { computeCommandCenterMetrics } from "@/lib/analytics/command-center-metrics";
import {
  computeInvestigationMetrics,
  type InvestigationMetrics,
} from "@/lib/analytics/investigation-metrics";
import {
  computeReliabilityMetrics,
  type ReliabilityMetrics,
} from "@/lib/analytics/reliability-metrics";
import {
  computeJordanMetrics,
  type JordanMetrics,
} from "@/lib/analytics/jordan-metrics";
import {
  computeEmployeeMetrics,
  type EmployeeMetrics,
} from "@/lib/analytics/employee-metrics";

type PageRow = { id: string; total_count: number | string };

const DEFAULT_SORT: IssueSort = { key: "createdAt", direction: "desc" };

async function pageIds(
  supabase: SupabaseClient,
  filters: IssueQueryFilters,
  limit: number,
  offset: number,
  sort: IssueSort = DEFAULT_SORT,
): Promise<{ ids: string[]; total: number }> {
  const payload = issueQueryFiltersToRpcPayload(filters, { recycleBinOnly: false });
  const { sortKey, ascending } = resolveFilterSort(sort);
  const { data, error } = await supabase.rpc("page_filtered_issues", {
    p_filters: payload,
    p_limit: limit,
    p_offset: offset,
    p_sort_key: sortKey,
    p_sort_asc: ascending,
  });
  if (error) throw new Error(error.message, { cause: error });
  const rows = (data ?? []) as PageRow[];
  return {
    ids: rows.map((r) => r.id),
    total: rows.length > 0 ? Number(rows[0].total_count) : 0,
  };
}

async function fetchByIds(supabase: SupabaseClient, ids: string[]): Promise<Issue[]> {
  if (ids.length === 0) return [];
  const byId = new Map<string, Issue>();
  for (let i = 0; i < ids.length; i += ISSUES_FETCH_CHUNK) {
    const chunk = ids.slice(i, i + ISSUES_FETCH_CHUNK);
    const { data, error } = await supabase.from("issues").select(ISSUES_ENRICHED_SELECT).in("id", chunk);
    if (error) throw new Error(error.message, { cause: error });
    for (const row of ((data ?? []) as unknown as IssueRowWithRelations[]).map(mapIssueFromRow)) {
      byId.set(row.id, row);
    }
  }
  return ids.map((id) => byId.get(id)).filter((row): row is Issue => Boolean(row));
}

/** Chunked fetch of filtered issues for Analytics aggregation (same cap as Issues export). */
export async function fetchAnalyticsIssues(
  supabase: SupabaseClient,
  filters: IssueQueryFilters,
): Promise<{ issues: Issue[]; truncated: boolean; rpcTotal: number }> {
  const issues: Issue[] = [];
  let offset = 0;
  let rpcTotal = 0;

  while (issues.length < ISSUES_MAX_EXPORT_ROWS) {
    const page = await pageIds(supabase, filters, ISSUES_FETCH_CHUNK, offset);
    rpcTotal = page.total;
    if (page.ids.length === 0) break;
    const batch = await fetchByIds(supabase, page.ids);
    issues.push(...batch);
    if (page.ids.length < ISSUES_FETCH_CHUNK) break;
    offset += ISSUES_FETCH_CHUNK;
  }

  const scoped = scopeIssuesByCreatedById(issues, filters.createdById);
  return {
    issues: scoped,
    truncated: rpcTotal > issues.length,
    rpcTotal,
  };
}

export async function loadCommandCenterMetrics(
  supabase: SupabaseClient,
  filters: IssueQueryFilters,
): Promise<CommandCenterMetrics> {
  const { issues, truncated } = await fetchAnalyticsIssues(supabase, filters);
  return computeCommandCenterMetrics(issues, filters, truncated);
}

export async function loadInvestigationMetrics(
  supabase: SupabaseClient,
  filters: IssueQueryFilters,
): Promise<InvestigationMetrics> {
  const { issues, truncated } = await fetchAnalyticsIssues(supabase, filters);
  return computeInvestigationMetrics(issues, filters, truncated);
}

export async function loadReliabilityMetrics(
  supabase: SupabaseClient,
  filters: IssueQueryFilters,
): Promise<ReliabilityMetrics> {
  const { issues, truncated } = await fetchAnalyticsIssues(supabase, filters);
  return computeReliabilityMetrics(issues, filters, truncated);
}

export async function loadJordanMetrics(
  supabase: SupabaseClient,
  filters: IssueQueryFilters,
): Promise<JordanMetrics> {
  const { issues, truncated } = await fetchAnalyticsIssues(supabase, filters);
  return computeJordanMetrics(issues, filters, truncated);
}

export async function loadEmployeeMetrics(
  supabase: SupabaseClient,
  filters: IssueQueryFilters,
): Promise<EmployeeMetrics> {
  const { issues, truncated } = await fetchAnalyticsIssues(supabase, filters);
  return computeEmployeeMetrics(issues, filters, truncated);
}

/**
 * Execute a drill: prefer RPC pagination when no post-filters;
 * otherwise load capped set, post-filter, then paginate in memory.
 */
export async function queryAnalyticsDrill(
  supabase: SupabaseClient,
  drill: AnalyticsDrill,
  page: number,
  pageSize: number,
): Promise<AnalyticsQueryResult> {
  const needsPostFilter = drillNeedsPostFilter(drill);

  if (!needsPostFilter) {
    const requestedPage = Math.max(1, page);
    const from = (requestedPage - 1) * pageSize;
    let pageResult = await pageIds(supabase, drill.filters, pageSize, from);
    // OFFSET past the last row returns no rows, so COUNT(*) OVER() is missing.
    if (pageResult.ids.length === 0 && from > 0) {
      pageResult = await pageIds(supabase, drill.filters, pageSize, 0);
    }
    const total = pageResult.total;
    const totalPages = computeTotalPages(total, pageSize);
    const safePage = clampPage(requestedPage, totalPages);
    const alreadyHaveSafePage = safePage === 1 && from > 0 && pageResult.ids.length > 0;
    if (safePage !== requestedPage && total > 0 && !alreadyHaveSafePage) {
      pageResult = await pageIds(supabase, drill.filters, pageSize, (safePage - 1) * pageSize);
    }
    const items = await fetchByIds(supabase, pageResult.ids);
    return {
      view: "issues",
      title: drill.title,
      breadcrumb: drill.breadcrumb,
      trust: drill.trust,
      trustNote: drill.trustNote,
      items,
      total,
      page: safePage,
      pageSize,
      totalPages,
      truncated: false,
    };
  }

  const { issues, truncated } = await fetchAnalyticsIssues(supabase, drill.filters);
  const filtered = filterIssuesForDrill(issues, drill);

  if (drill.view === "pairs") {
    const pairs = filterPairRowsForDrill(buildPairRows(filtered, 1), drill);
    const pageResult = paginateItems(pairs, page, pageSize);
    return {
      view: "pairs",
      title: drill.title,
      breadcrumb: drill.breadcrumb,
      trust: drill.trust,
      trustNote: drill.trustNote,
      ...pageResult,
      truncated,
    };
  }

  const pageResult = paginateItems(filtered, page, pageSize);
  return {
    view: "issues",
    title: drill.title,
    breadcrumb: drill.breadcrumb,
    trust: drill.trust,
    trustNote: drill.trustNote,
    ...pageResult,
    truncated,
  };
}
