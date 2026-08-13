"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { AnalyticsDrill } from "@/types/analytics";
import { useAuth } from "@/contexts/AuthContext";
import {
  defaultFilterState,
  describeFilterState,
  toIssueQueryFilters,
  type IssuesFilterState,
} from "@/lib/issue-filters";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
  analyticsResultsHref,
  fetchReliabilityMetrics,
} from "@/lib/analytics/analytics-client";
import { describeIssueQueryFilters } from "@/lib/analytics/analytics-filters";
import type {
  ReliabilityMetrics,
  ReliabilityPairRank,
} from "@/lib/analytics/reliability-metrics";
import { CHRONIC_REPEAT_THRESHOLD } from "@/lib/analytics/reliability-metrics";
import { IssueFilters } from "@/components/IssueFilters";
import { AnalyticsTrustBadge } from "@/components/analytics/AnalyticsTrustBadge";
import { InvestigationMetricCards } from "@/components/analytics/InvestigationMetricCards";
import { AnalyticsPrintExportBar } from "@/components/analytics/AnalyticsPrintExportBar";
import { dashboardPanel } from "@/components/issues/dashboard-ui";
import { Toasts } from "@/components/Toasts";
import { useToasts } from "@/hooks/useToasts";

const FILTER_DEBOUNCE_MS = 300;

const EMPTY: ReliabilityMetrics = {
  generatedAt: "",
  scannedIssues: 0,
  truncated: false,
  baseFilters: {},
  empty: true,
  summary: {
    totalIssues: 0,
    uniquePairs: 0,
    chronicPairs: 0,
    chronicPairRate: 0,
    issuesFromChronicPairs: 0,
    chronicIssueShare: 0,
    maxRepeatCount: 0,
    drills: {
      allIssues: {
        title: "All issues",
        breadcrumb: ["Analytics", "Reliability"],
        filters: {},
      },
      allPairs: {
        title: "Pairs",
        breadcrumb: ["Analytics", "Reliability"],
        filters: {},
        view: "pairs",
      },
      chronicPairs: {
        title: "Chronic",
        breadcrumb: ["Analytics", "Reliability"],
        filters: {},
        view: "pairs",
        pairMinRepeat: CHRONIC_REPEAT_THRESHOLD,
      },
      chronicIssues: {
        title: "Chronic issues",
        breadcrumb: ["Analytics", "Reliability"],
        filters: {},
        repeatCountMin: CHRONIC_REPEAT_THRESHOLD,
      },
    },
  },
  intensityBands: [],
  chronicRanking: [],
  vehicleConcentration: {
    top5Share: 0,
    top10Share: 0,
    top5Drill: { title: "", breadcrumb: [], filters: {} },
    top10Drill: { title: "", breadcrumb: [], filters: {} },
    topLabels: [],
  },
  imeiConcentration: {
    top5Share: 0,
    top10Share: 0,
    top5Drill: { title: "", breadcrumb: [], filters: {} },
    top10Drill: { title: "", breadcrumb: [], filters: {} },
    topLabels: [],
  },
  categoryChronicMatrix: [],
  jordan: {
    chronicIssuesJordan: 0,
    chronicPairsWithJordan: 0,
    jordanShareAmongChronicIssues: 0,
    drillChronicJordanIssues: { title: "", breadcrumb: [], filters: {} },
    drillChronicPairsWithJordan: { title: "", breadcrumb: [], filters: {} },
  },
  replacement: {
    chronicIssuesLinked: 0,
    chronicIssuesNew: 0,
    chronicIssuesUsed: 0,
    trustNote: "",
    drillLinked: { title: "", breadcrumb: [], filters: {} },
  },
  trustNotes: [],
};

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return iso.slice(0, 10);
}

export default function ReliabilityPage() {
  const { getAccessToken, isAdmin } = useAuth();
  const router = useRouter();

  const [filters, setFilters] = useState<IssuesFilterState>(defaultFilterState());
  const debouncedFilters = useDebouncedValue(filters, FILTER_DEBOUNCE_MS);
  const appliedFilters = useMemo(
    () => toIssueQueryFilters(debouncedFilters),
    [debouncedFilters],
  );
  const filtersKey = useMemo(() => JSON.stringify(appliedFilters), [appliedFilters]);

  const [metrics, setMetrics] = useState<ReliabilityMetrics>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedPairKey, setSelectedPairKey] = useState<string | null>(null);
  const { toasts, pushToast } = useToasts();

  const filterSummary = useMemo(() => {
    const ui = describeFilterState(debouncedFilters);
    return ui.length > 0 ? ui : describeIssueQueryFilters(appliedFilters);
  }, [debouncedFilters, appliedFilters]);

  const selectedPair: ReliabilityPairRank | null = useMemo(() => {
    if (!selectedPairKey) return null;
    return metrics.chronicRanking.find((p) => p.key === selectedPairKey) ?? null;
  }, [metrics.chronicRanking, selectedPairKey]);

  const openDrill = useCallback(
    (drill: AnalyticsDrill) => {
      router.push(analyticsResultsHref(drill));
    },
    [router],
  );

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    /* eslint-disable react-hooks/set-state-in-effect -- load when filters change */
    setLoading(true);
    setError(null);
    /* eslint-enable react-hooks/set-state-in-effect */
    void (async () => {
      try {
        const result = await fetchReliabilityMetrics(getAccessToken, appliedFilters);
        if (!cancelled) {
          setMetrics(result);
          setSelectedPairKey((prev) => {
            if (!prev) return prev;
            return result.chronicRanking.some((p) => p.key === prev) ? prev : null;
          });
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to load reliability metrics");
          setMetrics(EMPTY);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [filtersKey, appliedFilters, getAccessToken, isAdmin]);

  const summaryCards = useMemo(() => {
    const s = metrics.summary;
    return [
      {
        id: "total",
        label: "Total Issues",
        value: s.totalIssues,
        trust: "trusted" as const,
        drill: s.drills.allIssues,
      },
      {
        id: "pairs",
        label: "Unique Vehicle + IMEI Pairs",
        value: s.uniquePairs,
        trust: "trusted" as const,
        trustNote: "Distinct vehicle + IMEI combinations in the filtered issue set.",
        drill: s.drills.allPairs,
      },
      {
        id: "chronic",
        label: "Chronic Pairs",
        value: s.chronicPairs,
        subtitle: `repeat_count ≥ ${CHRONIC_REPEAT_THRESHOLD}`,
        trust: "trusted" as const,
        trustNote: "Pair issue volume — not same-failure recurrence.",
        drill: s.drills.chronicPairs,
      },
      {
        id: "chronic-rate",
        label: "Chronic Pair Rate",
        value: `${s.chronicPairRate}%`,
        subtitle: "Chronic pairs ÷ unique pairs",
        trust: "trusted" as const,
        drill: s.drills.chronicPairs,
      },
      {
        id: "chronic-issues",
        label: "Issues in Chronic Pairs",
        value: s.issuesFromChronicPairs,
        trust: "trusted" as const,
        drill: s.drills.chronicIssues,
      },
      {
        id: "chronic-share",
        label: "Chronic Issue Share",
        value: `${s.chronicIssueShare}%`,
        subtitle: "Chronic-pair issues ÷ total issues",
        trust: "trusted" as const,
        drill: s.drills.chronicIssues,
      },
      {
        id: "max-repeat",
        label: "Max Repeat Count",
        value: s.maxRepeatCount,
        trust: "trusted" as const,
        trustNote: "Highest shared pair repeat_count in scope.",
        drill: s.drills.chronicPairs,
      },
    ];
  }, [metrics.summary]);

  const summaryLines = useMemo(() => {
    const s = metrics.summary;
    return [
      `Total Issues: ${s.totalIssues}`,
      `Unique Pairs: ${s.uniquePairs}`,
      `Chronic Pairs: ${s.chronicPairs}`,
      `Chronic Pair Rate: ${s.chronicPairRate}%`,
      `Issues in Chronic Pairs: ${s.issuesFromChronicPairs}`,
      `Chronic Issue Share: ${s.chronicIssueShare}%`,
      `Max Repeat Count: ${s.maxRepeatCount}`,
    ];
  }, [metrics.summary]);

  const maxBandPairs = Math.max(1, ...metrics.intensityBands.map((b) => b.pairCount));

  return (
    <div className="space-y-6">
      <section className={`${dashboardPanel} space-y-3 p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              Reliability & Chronic
            </h2>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              Repeat intensity and chronic vehicle + IMEI pairs — issue volume, not same-failure
              recurrence or MTBF.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <AnalyticsPrintExportBar
              drill={metrics.summary.drills.allIssues}
              filterSummary={filterSummary}
              summaryLines={summaryLines}
              printTitle="MNVR Analytics — Reliability"
              getAccessToken={getAccessToken}
              onError={(msg) => pushToast("error", msg)}
              onSuccess={(msg) => pushToast("success", msg)}
            />
            <button
              type="button"
              className="analytics-no-print rounded-lg border border-zinc-200 px-3 py-2 text-sm dark:border-zinc-700"
              onClick={() => setFilters(defaultFilterState())}
            >
              Reset
            </button>
          </div>
        </div>
        <div className="analytics-no-print">
          <IssueFilters value={filters} onChange={setFilters} />
        </div>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Same filter engine as Issues / Investigation. Metrics and drills always use this scoped
          dataset.
          {metrics.truncated
            ? ` Scan capped at ${metrics.scannedIssues.toLocaleString()} rows.`
            : null}
        </p>
        {filterSummary.length > 0 ? (
          <p className="text-xs text-zinc-600 dark:text-zinc-300">
            Active scope: {filterSummary.join(" · ")}
          </p>
        ) : null}
      </section>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
          {error}
        </div>
      ) : null}

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          Executive reliability summary
        </h3>
        <InvestigationMetricCards metrics={summaryCards} loading={loading} onSelect={openDrill} />
      </section>

      <section className={`${dashboardPanel} space-y-3 p-4`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
              Repeat intensity distribution
            </h3>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Pair count by issues-in-scope band (vehicle + IMEI). Click a band to open pairs.
            </p>
          </div>
          <AnalyticsTrustBadge
            trust="trusted"
            note="Intensity within the current filter — not lifetime same-failure recurrence."
          />
        </div>
        {metrics.empty ? (
          <p className="text-sm text-zinc-500">No issues found for the selected filters.</p>
        ) : (
          <div className="flex h-44 items-end gap-3">
            {metrics.intensityBands.map((band) => (
              <button
                key={band.id}
                type="button"
                disabled={loading || band.pairCount === 0}
                onClick={() => openDrill(band.drillPairs)}
                className="flex min-w-0 flex-1 flex-col items-center gap-1 disabled:opacity-40"
                title={`${band.pairCount} pairs · ${band.issueCount} issues`}
              >
                <span className="text-xs tabular-nums text-zinc-600 dark:text-zinc-300">
                  {band.pairCount}
                </span>
                <div
                  className="w-full rounded-t bg-zinc-800 dark:bg-zinc-200"
                  style={{
                    height: `${Math.max(8, (band.pairCount / maxBandPairs) * 120)}px`,
                  }}
                />
                <span className="text-xs font-medium text-zinc-700 dark:text-zinc-200">
                  {band.label}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className={`${dashboardPanel} space-y-3 p-4`}>
          <h3 className="text-sm font-semibold">Vehicle issue concentration</h3>
          <p className="text-xs text-zinc-500">
            Share of scoped issues — not a vehicle failure rate. Distinct from vehicle+IMEI chronic
            pairs.
          </p>
          <ul className="space-y-2 text-sm">
            <li>
              <button
                type="button"
                className="text-left text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                onClick={() => openDrill(metrics.vehicleConcentration.top5Drill)}
              >
                Top 5 vehicles = {metrics.vehicleConcentration.top5Share}% of issues →
              </button>
            </li>
            <li>
              <button
                type="button"
                className="text-left text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                onClick={() => openDrill(metrics.vehicleConcentration.top10Drill)}
              >
                Top 10 vehicles = {metrics.vehicleConcentration.top10Share}% of issues →
              </button>
            </li>
          </ul>
        </section>
        <section className={`${dashboardPanel} space-y-3 p-4`}>
          <h3 className="text-sm font-semibold">IMEI issue concentration</h3>
          <p className="text-xs text-zinc-500">
            Share of scoped issues by device IMEI — volume concentration only.
          </p>
          <ul className="space-y-2 text-sm">
            <li>
              <button
                type="button"
                className="text-left text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                onClick={() => openDrill(metrics.imeiConcentration.top5Drill)}
              >
                Top 5 IMEIs = {metrics.imeiConcentration.top5Share}% of issues →
              </button>
            </li>
            <li>
              <button
                type="button"
                className="text-left text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                onClick={() => openDrill(metrics.imeiConcentration.top10Drill)}
              >
                Top 10 IMEIs = {metrics.imeiConcentration.top10Share}% of issues →
              </button>
            </li>
          </ul>
        </section>
      </div>

      <section className={`${dashboardPanel} overflow-hidden`}>
        <div className="border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <h3 className="text-sm font-semibold">Chronic pair ranking</h3>
          <p className="mt-1 text-xs text-zinc-500">
            Top pairs with repeat_count ≥ {CHRONIC_REPEAT_THRESHOLD}. Select a row for pair
            breakdown and trend.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900/50">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Vehicle</th>
                <th className="px-3 py-2">IMEI</th>
                <th className="px-3 py-2">Issues</th>
                <th className="px-3 py-2">Repeat</th>
                <th className="px-3 py-2">Band</th>
                <th className="px-3 py-2">PMM</th>
                <th className="px-3 py-2">M.B</th>
                <th className="px-3 py-2">SSD</th>
                <th className="px-3 py-2">Other</th>
                <th className="px-3 py-2">Jordan</th>
                <th className="px-3 py-2">Repl.</th>
                <th className="px-3 py-2">First</th>
                <th className="px-3 py-2">Last</th>
              </tr>
            </thead>
            <tbody>
              {metrics.chronicRanking.length === 0 ? (
                <tr>
                  <td colSpan={14} className="px-3 py-6 text-center text-zinc-500">
                    No chronic pairs in this scope.
                  </td>
                </tr>
              ) : (
                metrics.chronicRanking.map((row) => (
                  <tr
                    key={row.key}
                    className={[
                      "cursor-pointer border-t border-zinc-100 dark:border-zinc-800/80",
                      selectedPairKey === row.key ? "bg-zinc-100 dark:bg-zinc-800/60" : "hover:bg-zinc-50 dark:hover:bg-zinc-900/40",
                    ].join(" ")}
                    onClick={() => setSelectedPairKey(row.key)}
                  >
                    <td className="px-3 py-2 tabular-nums">{row.rank}</td>
                    <td className="px-3 py-2 font-medium">{row.vehicleNumber}</td>
                    <td className="px-3 py-2 font-mono text-xs">{row.deviceImei}</td>
                    <td className="px-3 py-2 tabular-nums">{row.issueCountInScope}</td>
                    <td className="px-3 py-2 tabular-nums">{row.repeatCount}</td>
                    <td className="px-3 py-2">{row.bandLabel}</td>
                    <td className="px-3 py-2 tabular-nums">{row.pmm}</td>
                    <td className="px-3 py-2 tabular-nums">{row.motherboard}</td>
                    <td className="px-3 py-2 tabular-nums">{row.ssd}</td>
                    <td className="px-3 py-2 tabular-nums">{row.other}</td>
                    <td className="px-3 py-2 tabular-nums">{row.jordan}</td>
                    <td className="px-3 py-2 tabular-nums">{row.replacementLinked}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{fmtDate(row.firstCreatedAt)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{fmtDate(row.lastCreatedAt)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {selectedPair ? (
        <section className={`${dashboardPanel} space-y-4 p-4`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold">
                Pair analysis — {selectedPair.vehicleNumber} / {selectedPair.deviceImei}
              </h3>
              <p className="mt-1 text-xs text-zinc-500">
                Issues in scope: {selectedPair.issueCountInScope} · repeat_count:{" "}
                {selectedPair.repeatCount} · band: {selectedPair.bandLabel} · active span:{" "}
                {selectedPair.activeDays != null ? `${selectedPair.activeDays} days` : "—"} (
                {fmtDate(selectedPair.firstCreatedAt)} → {fmtDate(selectedPair.lastCreatedAt)})
              </p>
            </div>
            <button
              type="button"
              className="text-sm font-medium text-blue-700 dark:text-blue-300"
              onClick={() => openDrill(selectedPair.drills.issues)}
            >
              Open all pair issues →
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                ["PMM", selectedPair.pmm, selectedPair.drills.pmm],
                ["M.B", selectedPair.motherboard, selectedPair.drills.motherboard],
                ["SSD", selectedPair.ssd, selectedPair.drills.ssd],
                ["Other", selectedPair.other, selectedPair.drills.other],
              ] as const
            ).map(([label, count, d]) => (
              <button
                key={label}
                type="button"
                onClick={() => openDrill(d)}
                className="rounded-lg border border-zinc-200 p-3 text-left hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
              >
                <div className="text-xs text-zinc-500">{label}</div>
                <div className="text-xl font-semibold tabular-nums">{count}</div>
              </button>
            ))}
          </div>
          <div>
            <h4 className="mb-2 text-sm font-medium">Issue trend (12 months)</h4>
            <div className="flex h-32 items-end gap-1">
              {selectedPair.monthlyTrend.map((pt) => {
                const max = Math.max(1, ...selectedPair.monthlyTrend.map((p) => p.count));
                return (
                  <button
                    key={pt.key}
                    type="button"
                    disabled={pt.count === 0}
                    onClick={() => openDrill(pt.drill)}
                    className="flex min-w-0 flex-1 flex-col items-center gap-1 disabled:opacity-30"
                    title={`${pt.label}: ${pt.count}`}
                  >
                    <div
                      className="w-full rounded-t bg-emerald-700 dark:bg-emerald-500"
                      style={{ height: `${Math.max(4, (pt.count / max) * 96)}px` }}
                    />
                    <span className="truncate text-[10px] text-zinc-500">{pt.label.split(" ")[0]}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      ) : null}

      <section className={`${dashboardPanel} space-y-3 p-4`}>
        <h3 className="text-sm font-semibold">Category × chronic matrix</h3>
        <div className="overflow-x-auto">
          <table className="min-w-[28rem] text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-left text-xs uppercase text-zinc-500">
                <th className="py-2 pr-4">Category</th>
                <th className="py-2 pr-4 text-right">All issues</th>
                <th className="py-2 pr-4 text-right">Chronic-pair issues</th>
                <th className="py-2 text-right">Chronic share</th>
              </tr>
            </thead>
            <tbody>
              {metrics.categoryChronicMatrix.map((row) => (
                <tr key={row.field} className="border-b border-zinc-100 dark:border-zinc-800">
                  <td className="py-2 pr-4 font-medium">{row.shortLabel}</td>
                  <td className="py-2 pr-4 text-right">
                    <button
                      type="button"
                      className="tabular-nums text-blue-700 hover:underline dark:text-blue-300"
                      onClick={() => openDrill(row.drillAll)}
                    >
                      {row.allIssues}
                    </button>
                  </td>
                  <td className="py-2 pr-4 text-right">
                    <button
                      type="button"
                      className="tabular-nums text-blue-700 hover:underline dark:text-blue-300"
                      onClick={() => openDrill(row.drillChronic)}
                    >
                      {row.chronicPairIssues}
                    </button>
                  </td>
                  <td className="py-2 text-right tabular-nums">{row.chronicShare}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className={`${dashboardPanel} space-y-3 p-4`}>
          <h3 className="text-sm font-semibold">Jordan × chronic</h3>
          <ul className="space-y-2 text-sm">
            <li>
              <button
                type="button"
                className="text-left text-blue-700 hover:underline dark:text-blue-300"
                onClick={() => openDrill(metrics.jordan.drillChronicJordanIssues)}
              >
                Chronic-pair issues reported to Jordan: {metrics.jordan.chronicIssuesJordan} →
              </button>
            </li>
            <li>
              Jordan share among chronic-pair issues: {metrics.jordan.jordanShareAmongChronicIssues}%
            </li>
            <li>
              <button
                type="button"
                className="text-left text-blue-700 hover:underline dark:text-blue-300"
                onClick={() => openDrill(metrics.jordan.drillChronicPairsWithJordan)}
              >
                Chronic pairs with Jordan activity: {metrics.jordan.chronicPairsWithJordan} →
              </button>
            </li>
          </ul>
        </section>
        <section className={`${dashboardPanel} space-y-3 p-4`}>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold">Replacement × chronic</h3>
            <AnalyticsTrustBadge trust="caveat" note={metrics.replacement.trustNote} />
          </div>
          <ul className="space-y-2 text-sm">
            <li>
              <button
                type="button"
                className="text-left text-blue-700 hover:underline dark:text-blue-300"
                onClick={() => openDrill(metrics.replacement.drillLinked)}
              >
                Chronic-pair issues with replacement snapshot:{" "}
                {metrics.replacement.chronicIssuesLinked} →
              </button>
            </li>
            <li>NEW (SSD/MB snapshot): {metrics.replacement.chronicIssuesNew}</li>
            <li>USED (SSD/MB snapshot): {metrics.replacement.chronicIssuesUsed}</li>
          </ul>
          <p className="text-xs text-zinc-500">{metrics.replacement.trustNote}</p>
        </section>
      </div>

      <section className={`${dashboardPanel} space-y-2 p-4`}>
        <h3 className="text-sm font-semibold">Data trust</h3>
        <ul className="list-inside list-disc space-y-1 text-xs text-zinc-600 dark:text-zinc-300">
          {metrics.trustNotes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </section>

      <Toasts toasts={toasts} />
    </div>
  );
}
