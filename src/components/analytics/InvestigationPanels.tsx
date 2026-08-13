"use client";

import type { AnalyticsDrill } from "@/types/analytics";
import type { MonthTrendPoint, PhraseRank, RankedEntity } from "@/lib/analytics/investigation-metrics";
import type { EmployeeRankRow } from "@/lib/analytics/employee-metrics";
import { dashboardPanel } from "@/components/issues/dashboard-ui";

export function RankedEntityTable({
  title,
  description,
  rows,
  onSelect,
}: {
  title: string;
  description?: string;
  rows: RankedEntity[];
  onSelect: (drill: AnalyticsDrill) => void;
}) {
  return (
    <section className={`${dashboardPanel} overflow-hidden`}>
      <div className="border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">{title}</h3>
        {description ? (
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{description}</p>
        ) : null}
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900/50 dark:text-zinc-400">
            <tr>
              <th className="px-3 py-2">Entity</th>
              <th className="px-3 py-2">Issues</th>
              <th className="px-3 py-2">% of category</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-6 text-center text-zinc-500">
                  No rows in this category.
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.key} className="border-t border-zinc-100 dark:border-zinc-800/80">
                  <td className="px-3 py-2 font-medium text-zinc-900 dark:text-zinc-50">{row.label}</td>
                  <td className="px-3 py-2 tabular-nums">{row.count}</td>
                  <td className="px-3 py-2 tabular-nums">{row.percent}%</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => onSelect(row.drill)}
                      className="rounded-md border border-zinc-200 px-2 py-1 text-xs font-medium hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      Investigate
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
      <div className="border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
          Failure phrases (Pareto)
        </h3>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          Free-text values from the selected component field. Synonyms are not merged — directional
          classification.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900/50 dark:text-zinc-400">
            <tr>
              <th className="px-3 py-2">Phrase</th>
              <th className="px-3 py-2">Count</th>
              <th className="px-3 py-2">%</th>
              <th className="px-3 py-2">Cum %</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-zinc-500">
                  No phrases recorded.
                </td>
              </tr>
            ) : (
              rows.slice(0, 20).map((row) => (
                <tr key={row.phrase} className="border-t border-zinc-100 dark:border-zinc-800/80">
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
                      className="rounded-md border border-zinc-200 px-2 py-1 text-xs font-medium hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      Investigate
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
      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Monthly trend</h3>
      {insufficient ? (
        <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
          Insufficient data for a strong trend signal (need ≥5 issues and ≥2 months with activity).
          Bars remain clickable for period inspection.
        </p>
      ) : (
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          Click a month to open that period&apos;s underlying issues.
        </p>
      )}
      <ul className="mt-4 space-y-2">
        {points.map((p) => (
          <li key={p.key}>
            <button
              type="button"
              onClick={() => onSelect(p.drill)}
              className="group flex w-full items-center gap-3 rounded-md px-1 py-1 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/40"
            >
              <span className="w-16 shrink-0 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                {p.label}
              </span>
              <span className="relative h-6 min-w-0 flex-1 overflow-hidden rounded bg-zinc-100 dark:bg-zinc-800">
                <span
                  className="absolute inset-y-0 left-0 bg-zinc-900/80 group-hover:bg-zinc-900 dark:bg-zinc-100/80"
                  style={{ width: `${Math.round((p.count / max) * 100)}%` }}
                />
              </span>
              <span className="w-10 shrink-0 text-right text-sm font-semibold tabular-nums text-blue-700 dark:text-blue-300">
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
      <div className="border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">Employee ranking</h3>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          Ranked by all-time issues in the current filter scope. Ownership is{" "}
          <code className="rounded bg-zinc-100 px-1 dark:bg-zinc-800">created_by</code>. Click a row
          to open that employee&apos;s issues.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500 dark:bg-zinc-900/50 dark:text-zinc-400">
            <tr>
              <th className="px-3 py-2">Rank</th>
              <th className="px-3 py-2">Employee</th>
              <th className="px-3 py-2">All-time</th>
              <th className="px-3 py-2">This month ({monthLabels.thisMonth})</th>
              <th className="px-3 py-2">Previous month ({monthLabels.previousMonth})</th>
              <th className="px-3 py-2">MoM %</th>
              <th className="px-3 py-2">% of total</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-zinc-500">
                  {loading ? "Loading…" : "No employees in this filter scope."}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="border-t border-zinc-100 dark:border-zinc-800/80">
                  <td className="px-3 py-2 tabular-nums text-zinc-500">{row.rank}</td>
                  <td className="px-3 py-2 font-medium text-zinc-900 dark:text-zinc-50">{row.name}</td>
                  <td className="px-3 py-2 tabular-nums">{row.allTime}</td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => onSelect(row.drillThisMonth)}
                      className="tabular-nums text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
                    >
                      {row.thisMonth}
                    </button>
                  </td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => onSelect(row.drillPreviousMonth)}
                      className="tabular-nums text-blue-700 underline-offset-2 hover:underline dark:text-blue-300"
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
                      className="rounded-md border border-zinc-200 px-2 py-1 text-xs font-medium hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      View issues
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
