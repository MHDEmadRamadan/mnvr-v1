"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { AnalyticsDrill } from "@/types/analytics";
import { toUserMessage } from "@/lib/user-error";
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
import { AnalyticsBody } from "@/components/analytics/AnalyticsBody";
import { AnalyticsFilterPanel } from "@/components/analytics/AnalyticsFilterPanel";
import { AnalyticsTrustBadge } from "@/components/analytics/AnalyticsTrustBadge";
import { InvestigationMetricCards } from "@/components/analytics/InvestigationMetricCards";
import { AnalyticsPrintExportBar } from "@/components/analytics/AnalyticsPrintExportBar";
import { formatDisplayDay } from "@/components/data-table/cells";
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
  return formatDisplayDay(iso);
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
  const [attempt, setAttempt] = useState(0);
  const ready = metrics.generatedAt !== "";
  const [selectedPairKey, setSelectedPairKey] = useState<string | null>(null);
  const { toasts, pushToast, dismissToast } = useToasts();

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
          setError(toUserMessage(e, "Try again in a moment."));
          setMetrics(EMPTY);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [filtersKey, appliedFilters, getAccessToken, isAdmin, attempt]);

  const summaryCards = useMemo(() => {
    const s = metrics.summary;
    return [
      {
        id: "total",
        label: "Total issues",
        value: s.totalIssues,
        trust: "trusted" as const,
        drill: s.drills.allIssues,
      },
      {
        id: "pairs",
        label: "Vehicle and device pairs",
        value: s.uniquePairs,
        trust: "trusted" as const,
        trustNote: "Distinct vehicle + IMEI combinations in the filtered issue set.",
        drill: s.drills.allPairs,
      },
      {
        id: "chronic",
        label: "Chronic pairs",
        value: s.chronicPairs,
        subtitle: `${CHRONIC_REPEAT_THRESHOLD} or more visits`,
        trust: "trusted" as const,
        trustNote: "Counts visits, not repeats of the same fault.",
        drill: s.drills.chronicPairs,
      },
      {
        id: "chronic-rate",
        label: "Chronic pair rate",
        value: `${s.chronicPairRate}%`,
        subtitle: "Chronic pairs ÷ unique pairs",
        trust: "trusted" as const,
        drill: s.drills.chronicPairs,
      },
      {
        id: "chronic-issues",
        label: "Issues in chronic pairs",
        value: s.issuesFromChronicPairs,
        trust: "trusted" as const,
        drill: s.drills.chronicIssues,
      },
      {
        id: "chronic-share",
        label: "Chronic issue share",
        value: `${s.chronicIssueShare}%`,
        subtitle: "Chronic-pair issues ÷ total issues",
        trust: "trusted" as const,
        drill: s.drills.chronicIssues,
      },
      {
        id: "max-repeat",
        label: "Max repeat count",
        value: s.maxRepeatCount,
        trust: "trusted" as const,
        trustNote: "Most visits for one vehicle and device among the selected issues.",
        drill: s.drills.chronicPairs,
      },
    ];
  }, [metrics.summary]);

  const summaryLines = useMemo(() => {
    const s = metrics.summary;
    return [
      `Total issues: ${s.totalIssues}`,
      `Unique pairs: ${s.uniquePairs}`,
      `Chronic pairs: ${s.chronicPairs}`,
      `Chronic pair rate: ${s.chronicPairRate}%`,
      `Issues in chronic pairs: ${s.issuesFromChronicPairs}`,
      `Chronic issue share: ${s.chronicIssueShare}%`,
      `Max repeat count: ${s.maxRepeatCount}`,
    ];
  }, [metrics.summary]);

  const maxBandPairs = Math.max(1, ...metrics.intensityBands.map((b) => b.pairCount));

  return (
    <div className="space-y-6">
      <AnalyticsFilterPanel
        title="Reliability"
        description="Vehicles and devices that keep coming back. This counts visits for the same vehicle and device, not repeats of the same fault."
        filters={filters}
        onChange={setFilters}
        actions={
          <AnalyticsPrintExportBar
              drill={metrics.summary.drills.allIssues}
              filterSummary={filterSummary}
              summaryLines={summaryLines}
              printTitle="MNVR Analytics — Reliability"
              getAccessToken={getAccessToken}
              onError={(msg) => pushToast("error", msg)}
              onSuccess={(msg) => pushToast("success", msg)}
            />
        }
        scannedIssues={metrics.scannedIssues}
        truncated={metrics.truncated}
        error={error}
        ready={ready}
        onRetry={() => setAttempt((n) => n + 1)}
      />

      <AnalyticsBody ready={ready} failed={!!error}>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-ink">
          Summary
        </h3>
        <InvestigationMetricCards metrics={summaryCards} loading={loading} onSelect={openDrill} />
      </section>

      <section className={`${dashboardPanel} space-y-3 p-4`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-ink">
              How often the same device comes back
            </h3>
            <p className="mt-1 text-xs text-ink-muted">
              Number of vehicle and device pairs by how many visits they had. Choose a bar to see them.
            </p>
          </div>
          <AnalyticsTrustBadge
            trust="trusted"
            note="Counts the selected issues only, not the device's whole life."
          />
        </div>
        {metrics.empty ? (
          <p className="text-sm text-ink-muted">No issues found for the selected filters.</p>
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
                <span className="text-xs tabular-nums text-ink-soft">
                  {band.pairCount}
                </span>
                <div
                  className="w-full rounded-t bg-accent"
                  style={{
                    height: `${Math.max(8, (band.pairCount / maxBandPairs) * 120)}px`,
                  }}
                />
                <span className="text-xs font-medium text-ink-soft">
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
          <p className="text-xs text-ink-muted">
            Share of the selected issues. This is not a failure rate.
          </p>
          <ul className="space-y-2 text-sm">
            <li>
              <button
                type="button"
                className="text-left text-accent underline-offset-2 hover:underline"
                onClick={() => openDrill(metrics.vehicleConcentration.top5Drill)}
              >
                Top 5 vehicles = {metrics.vehicleConcentration.top5Share}% of issues →
              </button>
            </li>
            <li>
              <button
                type="button"
                className="text-left text-accent underline-offset-2 hover:underline"
                onClick={() => openDrill(metrics.vehicleConcentration.top10Drill)}
              >
                Top 10 vehicles = {metrics.vehicleConcentration.top10Share}% of issues →
              </button>
            </li>
          </ul>
        </section>
        <section className={`${dashboardPanel} space-y-3 p-4`}>
          <h3 className="text-sm font-semibold">IMEI issue concentration</h3>
          <p className="text-xs text-ink-muted">
            Share of the selected issues, counted per device.
          </p>
          <ul className="space-y-2 text-sm">
            <li>
              <button
                type="button"
                className="text-left text-accent underline-offset-2 hover:underline"
                onClick={() => openDrill(metrics.imeiConcentration.top5Drill)}
              >
                Top 5 IMEIs = {metrics.imeiConcentration.top5Share}% of issues →
              </button>
            </li>
            <li>
              <button
                type="button"
                className="text-left text-accent underline-offset-2 hover:underline"
                onClick={() => openDrill(metrics.imeiConcentration.top10Drill)}
              >
                Top 10 IMEIs = {metrics.imeiConcentration.top10Share}% of issues →
              </button>
            </li>
          </ul>
        </section>
      </div>

      <section className={`${dashboardPanel} overflow-hidden`}>
        <div className="border-b border-line px-4 py-3">
          <h3 className="text-sm font-semibold">Chronic pair ranking</h3>
          <p className="mt-1 text-xs text-ink-muted">
            Pairs with {CHRONIC_REPEAT_THRESHOLD} or more visits. Select a row for pair
            breakdown and trend.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-subtle text-xs text-ink-muted">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Vehicle</th>
                <th className="px-3 py-2">IMEI</th>
                <th className="px-3 py-2">Issues</th>
                <th className="px-3 py-2">Repeat</th>
                <th className="px-3 py-2">Band</th>
                <th className="px-3 py-2">PMM</th>
                <th className="px-3 py-2">Motherboard</th>
                <th className="px-3 py-2">SSD</th>
                <th className="px-3 py-2">Other</th>
                <th className="px-3 py-2">Jordan</th>
                <th className="px-3 py-2">Replaced</th>
                <th className="px-3 py-2">First</th>
                <th className="px-3 py-2">Last</th>
              </tr>
            </thead>
            <tbody>
              {metrics.chronicRanking.length === 0 ? (
                <tr>
                  <td colSpan={14} className="px-3 py-6 text-center text-ink-muted">
                    No vehicle and device pair has this many visits.
                  </td>
                </tr>
              ) : (
                metrics.chronicRanking.map((row) => (
                  <tr
                    key={row.key}
                    className={[
                      "cursor-pointer border-t border-line",
                      selectedPairKey === row.key ? "bg-hover" : "hover:bg-subtle",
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
              <p className="mt-1 text-xs text-ink-muted">
                Selected issues: {selectedPair.issueCountInScope} · repeat count:{" "}
                {selectedPair.repeatCount} · band: {selectedPair.bandLabel} · active span:{" "}
                {selectedPair.activeDays != null ? `${selectedPair.activeDays} days` : "—"} (
                {fmtDate(selectedPair.firstCreatedAt)} → {fmtDate(selectedPair.lastCreatedAt)})
              </p>
            </div>
            <button
              type="button"
              className="text-sm font-medium text-accent"
              onClick={() => openDrill(selectedPair.drills.issues)}
            >
              Open all pair issues →
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                ["PMM", selectedPair.pmm, selectedPair.drills.pmm],
                ["Motherboard", selectedPair.motherboard, selectedPair.drills.motherboard],
                ["SSD", selectedPair.ssd, selectedPair.drills.ssd],
                ["Other", selectedPair.other, selectedPair.drills.other],
              ] as const
            ).map(([label, count, d]) => (
              <button
                key={label}
                type="button"
                onClick={() => openDrill(d)}
                className="rounded-lg border border-line p-3 text-left hover:bg-subtle"
              >
                <div className="text-xs text-ink-muted">{label}</div>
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
                      className="w-full rounded-t bg-accent"
                      style={{ height: `${Math.max(4, (pt.count / max) * 96)}px` }}
                    />
                    <span className="truncate text-xs text-ink-muted">{pt.label.split(" ")[0]}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      ) : null}

      <section className={`${dashboardPanel} space-y-3 p-4`}>
        <h3 className="text-sm font-semibold">Chronic pairs by failure category</h3>
        <div className="overflow-x-auto">
          <table className="min-w-[28rem] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-ink-muted">
                <th className="py-2 pr-4">Category</th>
                <th className="py-2 pr-4 text-right">All issues</th>
                <th className="py-2 pr-4 text-right">Chronic-pair issues</th>
                <th className="py-2 text-right">Chronic share</th>
              </tr>
            </thead>
            <tbody>
              {metrics.categoryChronicMatrix.map((row) => (
                <tr key={row.field} className="border-b border-line">
                  <td className="py-2 pr-4 font-medium">{row.shortLabel}</td>
                  <td className="py-2 pr-4 text-right">
                    <button
                      type="button"
                      className="tabular-nums text-accent hover:underline"
                      onClick={() => openDrill(row.drillAll)}
                    >
                      {row.allIssues}
                    </button>
                  </td>
                  <td className="py-2 pr-4 text-right">
                    <button
                      type="button"
                      className="tabular-nums text-accent hover:underline"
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
          <h3 className="text-sm font-semibold">Chronic pairs and Jordan</h3>
          <ul className="space-y-2 text-sm">
            <li>
              <button
                type="button"
                className="text-left text-accent hover:underline"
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
                className="text-left text-accent hover:underline"
                onClick={() => openDrill(metrics.jordan.drillChronicPairsWithJordan)}
              >
                Chronic pairs with Jordan activity: {metrics.jordan.chronicPairsWithJordan} →
              </button>
            </li>
          </ul>
        </section>
        <section className={`${dashboardPanel} space-y-3 p-4`}>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold">Chronic pairs and replacements</h3>
            <AnalyticsTrustBadge trust="caveat" note={metrics.replacement.trustNote} />
          </div>
          <ul className="space-y-2 text-sm">
            <li>
              <button
                type="button"
                className="text-left text-accent hover:underline"
                onClick={() => openDrill(metrics.replacement.drillLinked)}
              >
                Chronic-pair issues with a replacement:{" "}
                {metrics.replacement.chronicIssuesLinked} →
              </button>
            </li>
            <li>New SSD or motherboard: {metrics.replacement.chronicIssuesNew}</li>
            <li>Used SSD or motherboard: {metrics.replacement.chronicIssuesUsed}</li>
          </ul>
          <p className="text-xs text-ink-muted">{metrics.replacement.trustNote}</p>
        </section>
      </div>

      <section className={`${dashboardPanel} space-y-2 p-4`}>
        <h3 className="text-sm font-semibold">Data notes</h3>
        <ul className="list-inside list-disc space-y-1 text-xs text-ink-soft">
          {metrics.trustNotes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </section>
      </AnalyticsBody>

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
