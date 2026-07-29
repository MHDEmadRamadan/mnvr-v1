import {
  ALL_FORM_SUGGESTION_FIELDS,
  isFormSuggestionFieldName,
  type FormSuggestionFieldName,
} from "@/lib/form-suggestions/field-map";
import { isValidAccessToken } from "@/lib/auth-token";
import type { IssueFilterRpcPayload } from "@/lib/issues/filter-rpc";

type SuggestionsResponse = {
  field?: string;
  values?: string[];
  suggestions?: Record<FormSuggestionFieldName, string[]>;
  error?: string;
};

async function authHeaders(getAccessToken: () => Promise<string | null>): Promise<HeadersInit> {
  const token = await getAccessToken();
  if (!isValidAccessToken(token)) {
    throw new Error("Not authenticated. Please sign in again.");
  }
  return { Authorization: `Bearer ${token}` };
}

async function fetchSuggestionsFromApi(
  getAccessToken: () => Promise<string | null>,
  fieldName?: string,
  filters?: IssueFilterRpcPayload,
): Promise<SuggestionsResponse> {
  const params = new URLSearchParams();
  if (fieldName) params.set("field", fieldName);
  if (filters && Object.keys(filters).length > 0) {
    params.set("filters", JSON.stringify(filters));
  }
  const res = await fetch(`/api/form-suggestions?${params.toString()}`, {
    headers: await authHeaders(getAccessToken),
    cache: "no-store",
  });
  const body = (await res.json()) as SuggestionsResponse;
  if (!res.ok) {
    throw new Error(body.error ?? `Failed to load suggestions (${res.status})`);
  }
  return body;
}

/**
 * Client-side getFieldSuggestions — live distinct values via API (no client cache).
 */
export async function getFieldSuggestions(
  getAccessToken: () => Promise<string | null>,
  fieldName: string,
  options?: { filters?: IssueFilterRpcPayload },
): Promise<string[]> {
  if (!isFormSuggestionFieldName(fieldName)) {
    throw new Error(`Unknown suggestion field: ${fieldName}`);
  }

  const body = await fetchSuggestionsFromApi(getAccessToken, fieldName, options?.filters);
  return body.values ?? [];
}

/** Prefetch all combobox suggestion lists (used when the form opens). */
export async function getAllFieldSuggestions(
  getAccessToken: () => Promise<string | null>,
  options?: { filters?: IssueFilterRpcPayload },
): Promise<Record<FormSuggestionFieldName, string[]>> {
  const body = await fetchSuggestionsFromApi(getAccessToken, undefined, options?.filters);
  const suggestions = body.suggestions ?? ({} as Record<FormSuggestionFieldName, string[]>);
  return Object.fromEntries(
    ALL_FORM_SUGGESTION_FIELDS.map((f) => [f, suggestions[f] ?? []]),
  ) as Record<FormSuggestionFieldName, string[]>;
}
