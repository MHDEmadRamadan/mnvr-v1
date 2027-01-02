"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { AnalyticsDrill, AnalyticsPairRow, AnalyticsQueryResult } from "@/types/analytics";
import { toUserMessage } from "@/lib/user-error";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import {
  inheritDrillPostFilters,
  parseDrill,
  withEntityFilters,
} from "@/lib/analytics/analytics-core";
import {
  analyticsResultsHref,
  fetchAnalyticsQuery,
} from "@/lib/analytics/analytics-client";
import { describeIssueQueryFilters } from "@/lib/analytics/analytics-filters";
import { AnalyticsTrustBadge } from "@/components/analytics/AnalyticsTrustBadge";
import { AnalyticsIssuesResultTable } from "@/components/analytics/AnalyticsIssuesResultTable";
import { AnalyticsPairsResultTable } from "@/components/analytics/AnalyticsPairsResultTable";
import { AnalyticsPrintExportBar } from "@/components/analytics/AnalyticsPrintExportBar";
import { IssueViewDrawer } from "@/components/issues/IssueViewDrawer";
import { IssuePagination } from "@/components/IssuePagination";
import { dashboardPanel } from "@/components/issues/dashboard-ui";
import { copyMaintenanceRecordToClipboard } from "@/lib/issues/export-csv";
import { Toasts } from "@/components/Toasts";
import { useViewedIssue } from "@/hooks/useViewedIssue";
import { useToasts } from "@/hooks/useToasts";

const PAGE_SIZE = 25;

function AnalyticsResultsInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { getAccessToken, isAdmin } = useAuth();
  const drillParam = searchParams.get("drill");
  const drill = useMemo(() => parseDrill(drillParam), [drillParam]);

  const [page, setPage] = useState(1);
  const [result, setResult] = useState<AnalyticsQueryResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { toasts, pushToast, dismissToast } = useToasts();
  const { viewIssue, setViewIssue, onLifecycleChange } = useViewedIssue(pushToast);
  const lastDrillParamRef = useRef<string | null>(null);

  const filterSummary = useMemo(() => {
    if (!drill) return [];
    const lines = describeIssueQueryFilters(drill.filters);
    if (drill.requireNonEmpty) lines.unshift(`Category field: ${drill.requireNonEmpty}`);
    if (drill.requireAnyReplacement) lines.push("Replacement: linked (any)");
    if (drill.requireJordanHasNote) lines.push("Jordan: has report note");
    if (drill.requireJordanNamedHandler) lines.push("Jordan: has named handler");
    if (drill.requireEmptyVehicle) lines.push("Vehicle: (empty)");
    if (drill.requireEmptyImei) lines.push("IMEI: (empty)");
    if (drill.requireReplacementNew) lines.push("Replacement: new");
    if (drill.requireReplacementUsed) lines.push("Replacement: used");
    if (drill.requireCreatedById) lines.push(`Employee id: ${drill.requireCreatedById}`);
    if (drill.requireEmptyCreatedBy) lines.push("Employee: (unassigned)");
    if (drill.requireExactField && drill.requireExactValue) {
      lines.push(`Exact ${drill.requireExactField}: ${drill.requireExactValue}`);
    }
    if (drill.pairRequireJordan) lines.push("Pairs: with Jordan activity");
    if (drill.repeatCountMin != null) {
      lines.push(
        drill.repeatCountMax != null
          ? `Repeat count: ${drill.repeatCountMin}–${drill.repeatCountMax}`
          : `Repeat count: ≥ ${drill.repeatCountMin}`,
      );
    }
    return lines;
  }, [drill]);

  const summaryLines = useMemo(() => {
    if (!result) return [];
    return [`Total results: ${result.total}`];
  }, [result]);

  useEffect(() => {
    if (!isAdmin || !drill) {
      return;
    }
    if (drillParam !== lastDrillParamRef.current) {
      lastDrillParamRef.current = drillParam;
      if (page !== 1) {
        /* eslint-disable react-hooks/set-state-in-effect -- new drill always loads page 1 */
        setPage(1);
        /* eslint-enable react-hooks/set-state-in-effect */
        return;
      }
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const data = await fetchAnalyticsQuery(getAccessToken, drill, page, PAGE_SIZE);
        if (!cancelled) setResult(data);
      } catch (e) {
        if (!cancelled) {
          setError(toUserMessage(e, "Try again in a moment."));
          setResult(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [drill, drillParam, page, getAccessToken, isAdmin, attempt]);

  const openPairIssues = useCallback(
    (pair: AnalyticsPairRow) => {
      if (!drill) return;
      const { filters, extra } = withEntityFilters(
        drill.filters,
        pair.vehicleNumber,
        pair.deviceImei,
      );
      const next: AnalyticsDrill = {
        title: `Issues — ${pair.vehicleNumber} / ${pair.deviceImei}`,
        breadcrumb: [...drill.breadcrumb, pair.vehicleNumber, pair.deviceImei],
        filters,
        view: "issues",
        ...inheritDrillPostFilters(drill),
        ...extra,
        trust: drill.trust ?? "trusted",
        trustNote:
          drill.trustNote ??
          "Issues for this vehicle + IMEI under the current Analytics filters.",
      };
      router.push(analyticsResultsHref(next));
    },
    [drill, router],
  );

  if (!drill) {
    return (
      <div className={`${dashboardPanel} p-6 text-sm text-ink-soft`}>
        This link is incomplete.{" "}
        <Link href="/analytics/command-center" className="font-medium text-accent underline">
          Go to the overview
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className={`${dashboardPanel} space-y-3 p-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs text-ink-muted">
              {drill.breadcrumb.join(" → ")}
            </p>
            <h2 className="mt-1 text-xl font-semibold text-ink">
              {result?.title ?? drill.title}
            </h2>
            <p className="mt-1 text-sm text-ink-muted">
              {loading
                ? "Loading…"
                : result
                  ? `${result.total.toLocaleString()} ${result.total === 1 ? "result" : "results"}`
                  : "—"}
              {result?.truncated ? " (limit reached)" : null}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {drill.trust ? (
              <AnalyticsTrustBadge trust={drill.trust} note={drill.trustNote} />
            ) : null}
            <AnalyticsPrintExportBar
              drill={drill}
              filterSummary={filterSummary}
              summaryLines={summaryLines}
              printTitle="MNVR Analytics — Results"
              getAccessToken={getAccessToken}
              onError={(msg) => pushToast("error", msg)}
              onSuccess={(msg) => pushToast("success", msg)}
            />
          </div>
        </div>
        {drill.trustNote ? (
          <p className="text-xs text-ink-muted">{drill.trustNote}</p>
        ) : null}
        {filterSummary.length > 0 ? (
          <p className="text-xs text-ink-soft">
            Scope: {filterSummary.join(" · ")}
          </p>
        ) : null}
        <Link
          href="/analytics/command-center"
          className="analytics-no-print inline-block text-sm font-medium text-accent"
        >
          ← Back to overview
        </Link>
      </div>

      {error ? (
        <Alert
          title="The records could not be loaded"
          action={
            <Button variant="secondary" size="sm" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          }
        >
          {error}
        </Alert>
      ) : null}

      {error ? null : result?.view === "pairs" ? (
        <AnalyticsPairsResultTable
          items={result.items}
          loading={loading}
          onOpenPair={openPairIssues}
        />
      ) : (
        <AnalyticsIssuesResultTable
          items={result?.view === "issues" ? result.items : []}
          loading={loading}
          page={result?.page ?? page}
          pageSize={PAGE_SIZE}
          onView={setViewIssue}
        />
      )}

      {result ? (
        <div className="analytics-no-print">
          <IssuePagination
            page={result.page}
            pageSize={result.pageSize}
            total={result.total}
            onPageChange={setPage}
            onPageSizeChange={() => undefined}
            hidePageSize
          />
        </div>
      ) : null}

      <IssueViewDrawer
        open={!!viewIssue}
        issue={viewIssue}
        onChanged={onLifecycleChange}
        onClose={() => setViewIssue(null)}
        onCopy={async (issue) => {
          try {
            await copyMaintenanceRecordToClipboard(issue);
            pushToast("success", "Copied maintenance record");
          } catch (e) {
            pushToast("error", toUserMessage(e, "Copy failed"));
          }
        }}
      />

      <Toasts toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default function AnalyticsResultsPage() {
  return (
    <Suspense
      fallback={
        <div className={`${dashboardPanel} p-6 text-sm text-ink-muted`}>Loading records…</div>
      }
    >
      <AnalyticsResultsInner />
    </Suspense>
  );
}
