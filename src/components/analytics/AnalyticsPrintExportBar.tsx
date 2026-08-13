"use client";

import { useCallback, useMemo, useState } from "react";
import type { AnalyticsDrill } from "@/types/analytics";
import type { IssueExportFormat } from "@/lib/issues/export-pipeline";
import { downloadAnalyticsExport } from "@/lib/analytics/analytics-client";
import { filterSummaryLineKey, uniqueFilterSummaryLines } from "@/lib/analytics/analytics-filters";
import { dashboardBtnPrimary } from "@/components/issues/dashboard-ui";

type Props = {
  drill: AnalyticsDrill;
  filterSummary: string[];
  summaryLines?: string[];
  /** Print report title (defaults to Analytics). */
  printTitle?: string;
  getAccessToken: () => Promise<string | null>;
  onError?: (message: string) => void;
  onSuccess?: (message: string) => void;
};

/**
 * Print / Export actions for Analytics modules and Result Workspace.
 * Export reuses the Issues export pipeline via /api/analytics/export.
 * Print opens a browser print dialog with context + summary + on-screen table.
 */
export function AnalyticsPrintExportBar({
  drill,
  filterSummary,
  summaryLines = [],
  printTitle = "MNVR Analytics",
  getAccessToken,
  onError,
  onSuccess,
}: Props) {
  const [exporting, setExporting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const uniqueFilters = useMemo(
    () => uniqueFilterSummaryLines(filterSummary),
    [filterSummary],
  );
  const uniqueSummary = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of summaryLines) {
      const line = raw.trim();
      if (!line || seen.has(line)) continue;
      seen.add(line);
      out.push(line);
    }
    return out;
  }, [summaryLines]);

  const runExport = useCallback(
    async (format: IssueExportFormat) => {
      setMenuOpen(false);
      setExporting(true);
      try {
        await downloadAnalyticsExport(getAccessToken, drill, format, uniqueFilters);
        onSuccess?.(format === "xlsx" ? "Excel export ready" : "CSV export ready");
      } catch (e) {
        onError?.(e instanceof Error ? e.message : "Export failed");
      } finally {
        setExporting(false);
      }
    },
    [drill, uniqueFilters, getAccessToken, onError, onSuccess],
  );

  const runPrint = useCallback(() => {
    window.print();
  }, []);

  return (
    <>
      {/* Print-only report header (hidden on screen) */}
      <div className="analytics-print-only hidden">
        <h1>{printTitle}</h1>
        <p className="print-meta">{drill.breadcrumb.join(" → ")}</p>
        <h2>{drill.title}</h2>
        {uniqueFilters.length > 0 ? (
          <section>
            <h3>Filters</h3>
            <ul>
              {uniqueFilters.map((line) => (
                <li key={filterSummaryLineKey(line)}>{line}</li>
              ))}
            </ul>
          </section>
        ) : null}
        {uniqueSummary.length > 0 ? (
          <section>
            <h3>Summary</h3>
            <ul>
              {uniqueSummary.map((line) => (
                <li key={filterSummaryLineKey(line)}>{line}</li>
              ))}
            </ul>
          </section>
        ) : null}
        {drill.trustNote ? (
          <p className="print-trust">
            Trust: {drill.trust ?? "n/a"} — {drill.trustNote}
          </p>
        ) : null}
        <h3>Underlying Issues</h3>
        <p className="print-meta">
          Printed view includes on-screen issue rows (visible columns). Use Export for the complete
          filtered set with all Issues columns including Jordan detail fields.
        </p>
      </div>

      <div className="analytics-no-print flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="rounded-lg border border-zinc-200 px-3 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800"
          onClick={runPrint}
        >
          Print
        </button>
        <div className="relative">
          <button
            type="button"
            disabled={exporting}
            className={dashboardBtnPrimary}
            onClick={() => setMenuOpen((o) => !o)}
          >
            {exporting ? "Exporting…" : "Export"}
          </button>
          {menuOpen ? (
            <div className="absolute right-0 z-20 mt-1 min-w-[14rem] rounded-lg border border-zinc-200 bg-white py-1 shadow-lg dark:border-zinc-700 dark:bg-zinc-900">
              <button
                type="button"
                className="block w-full px-3 py-2 text-left text-sm hover:bg-zinc-50 dark:hover:bg-zinc-800"
                onClick={() => void runExport("csv")}
              >
                Export Filtered to CSV
              </button>
              <button
                type="button"
                className="block w-full px-3 py-2 text-left text-sm hover:bg-zinc-50 dark:hover:bg-zinc-800"
                onClick={() => void runExport("xlsx")}
              >
                Export Filtered to Excel (.xlsx)
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}
