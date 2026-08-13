import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const reportsDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(reportsDir, "..", "..", "..");
const pagePath = join(reportsDir, "page.tsx");

describe("legacy /reports route", () => {
  it("redirects to Command Center and does not render the Reports product", () => {
    const src = readFileSync(pagePath, "utf8");
    assert.match(src, /redirect\("\/analytics\/command-center"\)/);
    assert.doesNotMatch(src, /useReports/);
    assert.doesNotMatch(src, /ReportsFiltersPanel/);
    assert.doesNotMatch(src, /ReportsResultsTable/);
    assert.doesNotMatch(src, /ReportsCharts/);
  });

  it("does not list Reports in the sidebar", () => {
    const sidebar = readFileSync(join(repoRoot, "src", "components", "layout", "Sidebar.tsx"), "utf8");
    assert.doesNotMatch(sidebar, /href:\s*"\/reports"/);
    assert.doesNotMatch(sidebar, /label:\s*"Reports"/);
  });

  it("keeps /reports admin-gated so bookmarks still require admin before redirect", () => {
    const authGate = readFileSync(join(repoRoot, "src", "components", "auth", "AuthGate.tsx"), "utf8");
    assert.match(authGate, /pathname\.startsWith\("\/reports"\)/);
  });

  it("does not keep Reports-only modules or APIs", () => {
    const gone = [
      "src/app/api/reports/query/route.ts",
      "src/app/api/reports/metrics/route.ts",
      "src/app/api/reports/export/route.ts",
      "src/components/reports/ReportsFiltersPanel.tsx",
      "src/components/reports/ReportsResultsTable.tsx",
      "src/components/reports/ReportsCharts.tsx",
      "src/components/reports/ReportsSummaryCards.tsx",
      "src/hooks/useReports.ts",
      "src/lib/reports/reports-client.ts",
      "src/lib/reports/reports-service.ts",
      "src/lib/reports/reports-export.ts",
      "src/lib/reports/reports-filters.ts",
      "src/lib/reports/reports-metrics.ts",
      "src/lib/reports/reports-query.ts",
      "src/lib/reports/reports-debug.ts",
      "src/types/reports.ts",
      "src/config/reports-table-config.ts",
    ];
    for (const rel of gone) {
      assert.equal(existsSync(join(repoRoot, rel)), false, `${rel} should be removed`);
    }
  });
});
