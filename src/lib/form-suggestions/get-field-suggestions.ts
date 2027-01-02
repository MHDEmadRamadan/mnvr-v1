import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ALL_FORM_SUGGESTION_FIELDS,
  isFormSuggestionFieldName,
  type FormSuggestionFieldName,
} from "@/lib/form-suggestions/field-map";
import type { IssueFilterRpcPayload } from "@/lib/issues/filter-rpc";

function collectDistinct(values: Iterable<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  out.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  return out;
}

/**
 * Fetch distinct values that exist on the currently filterable issues dataset.
 * No server-side cache — every call hits Postgres so results stay live.
 */
export async function getFieldSuggestions(
  supabase: SupabaseClient,
  fieldName: string,
  options?: {
    filters?: IssueFilterRpcPayload;
  },
): Promise<string[]> {
  if (!isFormSuggestionFieldName(fieldName)) {
    throw new Error(`Unknown suggestion field: ${fieldName}`);
  }

  const { data, error } = await supabase.rpc("get_field_suggestion_values", {
    p_field: fieldName,
    p_filters: options?.filters ?? {},
  });

  if (error) {
    throw new Error(`Failed to load suggestions for ${fieldName}: ${error.message}`, { cause: error });
  }

  const rows = (data ?? []) as unknown[];
  const values: string[] = [];
  for (const row of rows) {
    if (typeof row === "string") values.push(row);
    else if (row != null) values.push(String(row));
  }
  return collectDistinct(values);
}

/** Load all autocomplete field suggestions in parallel (maintenance form). */
export async function getAllFieldSuggestions(
  supabase: SupabaseClient,
  options?: {
    filters?: IssueFilterRpcPayload;
  },
): Promise<Record<FormSuggestionFieldName, string[]>> {
  const entries = await Promise.all(
    ALL_FORM_SUGGESTION_FIELDS.map(async (field) => {
      const values = await getFieldSuggestions(supabase, field, options);
      return [field, values] as const;
    }),
  );
  return Object.fromEntries(entries) as Record<FormSuggestionFieldName, string[]>;
}
