import { NextResponse } from "next/server";
import { createSupabaseClientForUser, getBearerToken, requireAdmin } from "@/lib/auth-server";
import { parseDrill } from "@/lib/analytics/analytics-core";
import { queryAnalyticsDrill } from "@/lib/analytics/analytics-service";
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
    const drill = parseDrill(searchParams.get("drill"));
    if (!drill) {
      return NextResponse.json({ error: "Missing or invalid drill context" }, { status: 400 });
    }

    const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);
    const pageSize = Math.min(100, Math.max(1, Number(searchParams.get("pageSize") ?? "25") || 25));

    const supabase = createSupabaseClientForUser(token);
    const result = await queryAnalyticsDrill(supabase, drill, page, pageSize);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Analytics query failed";
    reportServerError("analytics.query", error, request);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
