"use client";

import type { AnalyticsPairRow } from "@/types/analytics";
import { dashboardPanel } from "@/components/issues/dashboard-ui";
import { formatDisplayDate } from "@/components/data-table/cells";

type Props = {
  items: AnalyticsPairRow[];
  loading: boolean;
  onOpenPair: (pair: AnalyticsPairRow) => void;
};

export function AnalyticsPairsResultTable({ items, loading, onOpenPair }: Props) {
  return (
    <div className={`${dashboardPanel} overflow-hidden`}>
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-zinc-200 bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-400">
            <tr>
              <th className="px-3 py-2 font-semibold">Vehicle</th>
              <th className="px-3 py-2 font-semibold">IMEI</th>
              <th className="px-3 py-2 font-semibold">Repeat</th>
              <th className="px-3 py-2 font-semibold">Issues in scope</th>
              <th className="px-3 py-2 font-semibold">Jordan</th>
              <th className="px-3 py-2 font-semibold">First</th>
              <th className="px-3 py-2 font-semibold">Latest</th>
              <th className="px-3 py-2 font-semibold"> </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-zinc-500">
                  Loading pairs…
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-zinc-500">
                  No pairs match this drill.
                </td>
              </tr>
            ) : (
              items.map((row) => (
                <tr
                  key={row.key}
                  className="border-b border-zinc-100 dark:border-zinc-800/80"
                >
                  <td className="px-3 py-2 font-medium text-zinc-900 dark:text-zinc-50">
                    {row.vehicleNumber}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-zinc-700 dark:text-zinc-300">
                    {row.deviceImei}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{row.repeatCount}</td>
                  <td className="px-3 py-2 tabular-nums">{row.issueCountInScope}</td>
                  <td className="px-3 py-2 tabular-nums">{row.jordanCount}</td>
                  <td className="px-3 py-2 text-zinc-600 dark:text-zinc-400">
                    {formatDisplayDate(row.firstCreatedAt)}
                  </td>
                  <td className="px-3 py-2 text-zinc-600 dark:text-zinc-400">
                    {formatDisplayDate(row.lastCreatedAt)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => onOpenPair(row)}
                      className="rounded-md border border-zinc-200 px-2 py-1 text-xs font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800"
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
    </div>
  );
}
