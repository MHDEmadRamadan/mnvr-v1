import { NextResponse } from "next/server";
import { createSupabaseClientForUser, getBearerToken, requireAdmin } from "@/lib/auth-server";
import {
  buildPairRows,
  drillNeedsPostFilter,
  filterIssuesForDrill,
  filterPairRowsForDrill,
  parseDrill,
  pairKey,
  NO_IMEI_LABEL,
  NO_VEHICLE_LABEL,
} from "@/lib/analytics/analytics-core";
import { fetchAnalyticsIssues, queryAnalyticsDrill } from "@/lib/analytics/analytics-service";
import {
  buildIssueExportTable,
  buildIssueXlsxBlob,
  buildIssueCsvString,
  type IssueExportFormat,
} from "@/lib/issues/export-pipeline";
import { ANALYTICS_EXPORT_COLUMNS } from "@/lib/issues/export-columns";
import { ISSUES_MAX_EXPORT_ROWS } from "@/lib/issues-query";
import { reportServerError } from "@/lib/monitoring/report-server";

function stamp(): string {
  return new Date().toISOString().slice(0, 10);
}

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

    const format = (searchParams.get("format") ?? "xlsx") as IssueExportFormat;
    if (format !== "csv" && format !== "xlsx") {
      return NextResponse.json({ error: "format must be csv or xlsx" }, { status: 400 });
    }

    const filterSummaryRaw = searchParams.get("filterSummary");
    let filterSummary: string[] = [];
    if (filterSummaryRaw) {
      try {
        const parsed = JSON.parse(filterSummaryRaw) as unknown;
        if (Array.isArray(parsed)) filterSummary = parsed.map(String);
      } catch {
        filterSummary = [filterSummaryRaw];
      }
    }
    if (drill.breadcrumb?.length) {
      filterSummary = [`Context: ${drill.breadcrumb.join(" → ")}`, ...filterSummary];
    }
    if (drill.trustNote) filterSummary.push(`Trust: ${drill.trustNote}`);

    const supabase = createSupabaseClientForUser(token);

    let rows;
    if (drill.view === "pairs") {
      // Export issues that belong to pairs matching pair constraints.
      const { issues } = await fetchAnalyticsIssues(supabase, drill.filters);
      const filteredIssues = filterIssuesForDrill(issues, { ...drill, view: "issues" });
      const pairs = filterPairRowsForDrill(buildPairRows(filteredIssues, 1), drill);
      const allowed = new Set(pairs.map((p) => pairKey(p.vehicleNumber, p.deviceImei)));
      rows = filteredIssues.filter((issue) => {
      const vehicleNumber = (issue.vehicleNumber ?? "").trim() || NO_VEHICLE_LABEL;
      const deviceImei = (issue.deviceImei ?? "").trim() || NO_IMEI_LABEL;
      return allowed.has(pairKey(vehicleNumber, deviceImei));
      });
    } else if (drillNeedsPostFilter(drill)) {
      const { issues } = await fetchAnalyticsIssues(supabase, drill.filters);
      rows = filterIssuesForDrill(issues, drill);
    } else {
      const page = await queryAnalyticsDrill(supabase, drill, 1, ISSUES_MAX_EXPORT_ROWS);
      rows = page.view === "issues" ? page.items : [];
    }

    // Full export column set including Jordan detail fields (server-safe list).
    const table = buildIssueExportTable(rows, ANALYTICS_EXPORT_COLUMNS);
    const filenameBase = `analytics-${stamp()}`;

    if (format === "csv") {
      const csv = `\uFEFF${buildIssueCsvString(table)}`;
      return new NextResponse(csv, {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filenameBase}.csv"`,
        },
      });
    }

    const blob = await buildIssueXlsxBlob(table, {
      generatedAt: new Date(),
      generatedBy: admin.email ?? admin.profile.fullName ?? admin.id,
      filterSummary,
      totalRecords: rows.length,
    });
    const buffer = Buffer.from(await blob.arrayBuffer());
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filenameBase}.xlsx"`,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Analytics export failed";
    reportServerError("analytics.export", error, request);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
