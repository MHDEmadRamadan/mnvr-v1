import type { IssueQueryFilters } from "@/types/issue";
import type { AnalyticsDrill, AnalyticsQueryResult, CommandCenterMetrics } from "@/types/analytics";
import { buildAuthHeaders } from "@/lib/api-client";
import { serializeDrill } from "@/lib/analytics/analytics-core";
import { serializeAnalyticsFilters } from "@/lib/analytics/analytics-filters";
import type { InvestigationMetrics } from "@/lib/analytics/investigation-metrics";
import type { ReliabilityMetrics } from "@/lib/analytics/reliability-metrics";
import type { JordanMetrics } from "@/lib/analytics/jordan-metrics";
import type { EmployeeMetrics } from "@/lib/analytics/employee-metrics";

export { parseAnalyticsFilters, serializeAnalyticsFilters } from "@/lib/analytics/analytics-filters";

async function parseJson<T>(res: Response): Promise<T> {
  const body = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
  return body;
}

function authHeaders(getAccessToken: () => Promise<string | null>): Promise<HeadersInit> {
  return buildAuthHeaders(getAccessToken);
}

export async function fetchCommandCenterMetrics(
  getAccessToken: () => Promise<string | null>,
  filters: IssueQueryFilters,
): Promise<CommandCenterMetrics> {
  const params = new URLSearchParams({ filters: serializeAnalyticsFilters(filters) });
  const res = await fetch(`/api/analytics/command-center?${params.toString()}`, {
    headers: await authHeaders(getAccessToken),
  });
  return parseJson<CommandCenterMetrics>(res);
}

export async function fetchInvestigationMetrics(
  getAccessToken: () => Promise<string | null>,
  filters: IssueQueryFilters,
): Promise<InvestigationMetrics> {
  const params = new URLSearchParams({ filters: serializeAnalyticsFilters(filters) });
  const res = await fetch(`/api/analytics/investigation?${params.toString()}`, {
    headers: await authHeaders(getAccessToken),
  });
  return parseJson<InvestigationMetrics>(res);
}

export async function fetchReliabilityMetrics(
  getAccessToken: () => Promise<string | null>,
  filters: IssueQueryFilters,
): Promise<ReliabilityMetrics> {
  const params = new URLSearchParams({ filters: serializeAnalyticsFilters(filters) });
  const res = await fetch(`/api/analytics/reliability?${params.toString()}`, {
    headers: await authHeaders(getAccessToken),
  });
  return parseJson<ReliabilityMetrics>(res);
}

export async function fetchJordanMetrics(
  getAccessToken: () => Promise<string | null>,
  filters: IssueQueryFilters,
): Promise<JordanMetrics> {
  const params = new URLSearchParams({ filters: serializeAnalyticsFilters(filters) });
  const res = await fetch(`/api/analytics/jordan?${params.toString()}`, {
    headers: await authHeaders(getAccessToken),
  });
  return parseJson<JordanMetrics>(res);
}

export async function fetchEmployeeMetrics(
  getAccessToken: () => Promise<string | null>,
  filters: IssueQueryFilters,
): Promise<EmployeeMetrics> {
  const params = new URLSearchParams({ filters: serializeAnalyticsFilters(filters) });
  const res = await fetch(`/api/analytics/employees?${params.toString()}`, {
    headers: await authHeaders(getAccessToken),
  });
  return parseJson<EmployeeMetrics>(res);
}

export async function fetchAnalyticsQuery(
  getAccessToken: () => Promise<string | null>,
  drill: AnalyticsDrill,
  page: number,
  pageSize: number,
): Promise<AnalyticsQueryResult> {
  const params = new URLSearchParams({
    drill: serializeDrill(drill),
    page: String(page),
    pageSize: String(pageSize),
  });
  const res = await fetch(`/api/analytics/query?${params.toString()}`, {
    headers: await authHeaders(getAccessToken),
  });
  return parseJson<AnalyticsQueryResult>(res);
}

export function analyticsResultsHref(drill: AnalyticsDrill): string {
  return `/analytics/results?drill=${serializeDrill(drill)}`;
}

export async function downloadAnalyticsExport(
  getAccessToken: () => Promise<string | null>,
  drill: AnalyticsDrill,
  format: "csv" | "xlsx",
  filterSummary: string[] = [],
): Promise<void> {
  const params = new URLSearchParams({
    drill: serializeDrill(drill),
    format,
    filterSummary: JSON.stringify(filterSummary),
  });
  const res = await fetch(`/api/analytics/export?${params.toString()}`, {
    headers: await authHeaders(getAccessToken),
  });
  if (!res.ok) {
    let message = `Export failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }

  const blob = await res.blob();
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const match = /filename="([^"]+)"/.exec(disposition);
  const filename = match?.[1] ?? `analytics-export.${format}`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
