import { NextResponse } from "next/server";
import {
  getAllFieldSuggestions,
  getFieldSuggestions,
} from "@/lib/form-suggestions/get-field-suggestions";
import { isFormSuggestionFieldName } from "@/lib/form-suggestions/field-map";
import { createSupabaseClientForUser, getBearerToken, requireAuthenticated } from "@/lib/auth-server";
import { reportServerError } from "@/lib/monitoring/report-server";
import { sanitizeIssueFilterRpcPayload } from "@/lib/issues/filter-rpc";

function parseFiltersParam(raw: string | null) {
  if (!raw?.trim()) return {};
  try {
    return sanitizeIssueFilterRpcPayload(JSON.parse(raw) as unknown);
  } catch {
    return {};
  }
}

export async function GET(request: Request) {
  const user = await requireAuthenticated(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const token = getBearerToken(request);
  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const supabase = createSupabaseClientForUser(token);
    const { searchParams } = new URL(request.url);
    const field = searchParams.get("field");
    const filters = parseFiltersParam(searchParams.get("filters"));

    if (field) {
      if (!isFormSuggestionFieldName(field)) {
        return NextResponse.json({ error: `Unknown field: ${field}` }, { status: 400 });
      }
      const values = await getFieldSuggestions(supabase, field, { filters });
      return NextResponse.json({ field, values });
    }

    const suggestions = await getAllFieldSuggestions(supabase, { filters });
    return NextResponse.json({ suggestions });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load field suggestions";
    reportServerError("form-suggestions", error, request);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
