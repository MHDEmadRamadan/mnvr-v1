import { NextResponse } from "next/server";
import { createSupabaseClientForUser, getBearerToken, requireAdmin } from "@/lib/auth-server";
import { parseAnalyticsFilters } from "@/lib/analytics/analytics-filters";
import { loadInvestigationMetrics } from "@/lib/analytics/analytics-service";
import { reportServerError } from "@/lib/monitoring/report-server";

export async function GET(request: Request) {
  const admin = await requireAdmin(request);
  if (!admin) {
    const token = getBearerToken(request);
    return NextResponse.json(
      { error: token ? "Forbidden" : "Unauthorized" },
      { status: token ? 403 : 401 },
    );
  }

  try {
    const token = getBearerToken(request);
    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const filters = parseAnalyticsFilters(searchParams.get("filters"));
    const supabase = createSupabaseClientForUser(token);
    const metrics = await loadInvestigationMetrics(supabase, filters);
    return NextResponse.json(metrics);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Investigation metrics failed";
    reportServerError("analytics.investigation", error, request);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
