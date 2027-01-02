"use client";

import type { AnalyticsDrill } from "@/types/analytics";
import type { MonthTrendPoint, PhraseRank, RankedEntity } from "@/lib/analytics/investigation-metrics";
import type { EmployeeRankRow } from "@/lib/analytics/employee-metrics";
import { dashboardPanel } from "@/components/issues/dashboard-ui";

export function RankedEntityTable({
  title,
  entityLabel,
  description,
  rows,
  onSelect,
}: {
  title: string;
  /** Column heading for what is ranked. */
  entityLabel: string;
  description?: string;
  rows: RankedEntity[];
  onSelect: (drill: AnalyticsDrill) => void;
}) {
  return (
    <section className={`${dashboardPanel} overflow-hidden`}>
      <div className="border-b border-line px-4 py-3">
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        {description ? (
          <p className="mt-1 text-xs text-ink-muted">{description}</p>
        ) : null}
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-subtle text-xs text-ink-muted">
            <tr>
              <th className="px-3 py-2">{entityLabel}</th>
              <th className="px-3 py-2">Issues</th>
              <th className="px-3 py-2">Share</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-ink-muted">
                  Nothing recorded for these filters.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.key} className="border-t border-line">
                  <td className="px-3 py-2 font-medium text-ink">{row.label}</td>
                  <td className="px-3 py-2 tabular-nums">{row.count}</td>
                  <td className="px-3 py-2 tabular-nums">{row.percent}%</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => onSelect(row.drill)}
                      className="rounded-md border border-line px-2 py-1 text-xs font-medium hover:bg-subtle"
                    >
                      See records
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function PhraseParetoTable({
  rows,
  onSelect,
}: {
  rows: PhraseRank[];
  onSelect: (drill: AnalyticsDrill) => void;
}) {
  return (
    <section className={`${dashboardPanel} overflow-hidden`}>
      <div className="border-b border-line px-4 py-3">
        <h3 className="text-sm font-semibold text-ink">
          Most common descriptions
        </h3>
        <p className="mt-1 text-xs text-ink-muted">
          As typed by technicians. Different wordings of the same fault are counted separately.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-subtle text-xs text-ink-muted">
            <tr>
              <th className="px-3 py-2">Description</th>
              <th className="px-3 py-2">Count</th>
              <th className="px-3 py-2">Share</th>
              <th className="px-3 py-2">Running total</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-ink-muted">
                  No descriptions recorded.
                </td>
              </tr>
            ) : (
              rows.slice(0, 20).map((row) => (
                <tr key={row.phrase} className="border-t border-line">
                  <td className="max-w-[20rem] truncate px-3 py-2 font-medium" title={row.phrase}>
                    {row.phrase}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{row.count}</td>
                  <td className="px-3 py-2 tabular-nums">{row.percent}%</td>
                  <td className="px-3 py-2 tabular-nums">{row.cumulativePercent}%</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => onSelect(row.drill)}
                      className="rounded-md border border-line px-2 py-1 text-xs font-medium hover:bg-subtle"
                    >
                      See records
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function MonthlyTrendBars({
  points,
  insufficient,
  onSelect,
}: {
  points: MonthTrendPoint[];
  insufficient: boolean;
  onSelect: (drill: AnalyticsDrill) => void;
}) {
  const max = Math.max(1, ...points.map((p) => p.count));
  return (
    <section className={`${dashboardPanel} p-4`}>
      <h3 className="text-sm font-semibold text-ink">Monthly trend</h3>
      {insufficient ? (
        <p className="mt-2 text-xs text-warn">
          Too few records to show a trend yet. It needs at least 5 issues across 2 months.
        </p>
      ) : (
        <p className="mt-1 text-xs text-ink-muted">
          Choose a month to see its issues.
        </p>
      )}
      <ul className="mt-4 space-y-2">
        {points.map((p) => (
          <li key={p.key}>
            <button
              type="button"
              onClick={() => onSelect(p.drill)}
              className="group flex w-full items-center gap-3 rounded-md px-1 py-1 text-left hover:bg-subtle"
            >
              <span className="w-16 shrink-0 text-xs font-medium text-ink-soft">
                {p.label}
              </span>
              <span className="relative h-6 min-w-0 flex-1 overflow-hidden rounded bg-hover">
                <span
                  className="absolute inset-y-0 left-0 bg-accent group-hover:bg-accent-strong"
                  style={{ width: `${Math.round((p.count / max) * 100)}%` }}
                />
              </span>
              <span className="w-10 shrink-0 text-right text-sm font-semibold tabular-nums text-accent">
                {p.count}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function EmployeeRankingTable({
  rows,
  monthLabels,
  loading,
  onSelect,
}: {
  rows: EmployeeRankRow[];
  monthLabels: { thisMonth: string; previousMonth: string };
  loading?: boolean;
  onSelect: (drill: AnalyticsDrill) => void;
}) {
  return (
    <section className={`${dashboardPanel} overflow-hidden`}>
      <div className="border-b border-line px-4 py-3">
        <h3 className="text-sm font-semibold text-ink">Employee ranking</h3>
        <p className="mt-1 text-xs text-ink-muted">
          Ranked by number of issues created. Choose a row to see that person&apos;s issues.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-subtle text-xs text-ink-muted">
            <tr>
              <th className="px-3 py-2">Rank</th>
              <th className="px-3 py-2">Employee</th>
              <th className="px-3 py-2">All-time</th>
              <th className="px-3 py-2">This month ({monthLabels.thisMonth})</th>
              <th className="px-3 py-2">Previous month ({monthLabels.previousMonth})</th>
              <th className="px-3 py-2">Change</th>
              <th className="px-3 py-2">% of total</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-ink-muted">
                  {loading ? "Loading…" : "No employees match these filters."}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="border-t border-line">
                  <td className="px-3 py-2 tabular-nums text-ink-muted">{row.rank}</td>
                  <td className="px-3 py-2 font-medium text-ink">{row.name}</td>
                  <td className="px-3 py-2 tabular-nums">{row.allTime}</td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => onSelect(row.drillThisMonth)}
                      className="tabular-nums text-accent underline-offset-2 hover:underline"
                    >
                      {row.thisMonth}
                    </button>
                  </td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => onSelect(row.drillPreviousMonth)}
                      className="tabular-nums text-accent underline-offset-2 hover:underline"
                    >
                      {row.previousMonth}
                    </button>
                  </td>
                  <td className="px-3 py-2 tabular-nums">
                    {row.momChange == null
                      ? "n/a"
                      : `${row.momChange > 0 ? "+" : ""}${row.momChange}%`}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{row.percentOfTotal}%</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => onSelect(row.drill)}
                      className="rounded-md border border-line px-2 py-1 text-xs font-medium hover:bg-subtle"
                    >
                      See records
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
