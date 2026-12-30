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
          <thead className="border-b border-line bg-subtle text-xs text-ink-muted">
            <tr>
              <th className="px-3 py-2 font-semibold">Vehicle</th>
              <th className="px-3 py-2 font-semibold">IMEI</th>
              <th className="px-3 py-2 font-semibold">Repeat</th>
              <th className="px-3 py-2 font-semibold">Selected issues</th>
              <th className="px-3 py-2 font-semibold">Jordan</th>
              <th className="px-3 py-2 font-semibold">First</th>
              <th className="px-3 py-2 font-semibold">Latest</th>
              <th className="px-3 py-2 font-semibold"> </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-ink-muted">
                  Loading pairs…
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-ink-muted">
                  No pairs match this drill.
                </td>
              </tr>
            ) : (
              items.map((row) => (
                <tr
                  key={row.key}
                  className="border-b border-line"
                >
                  <td className="px-3 py-2 font-medium text-ink">
                    {row.vehicleNumber}
                  </td>
                  <td className="px-3 py-2 font-mono text-xs text-ink-soft">
                    {row.deviceImei}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{row.repeatCount}</td>
                  <td className="px-3 py-2 tabular-nums">{row.issueCountInScope}</td>
                  <td className="px-3 py-2 tabular-nums">{row.jordanCount}</td>
                  <td className="px-3 py-2 text-ink-soft">
                    {formatDisplayDate(row.firstCreatedAt)}
                  </td>
                  <td className="px-3 py-2 text-ink-soft">
                    {formatDisplayDate(row.lastCreatedAt)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => onOpenPair(row)}
                      className="rounded-md border border-line px-2 py-1 text-xs font-medium text-ink hover:bg-subtle"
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
