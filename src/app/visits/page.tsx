"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { ErrorNote, StatusBadge, VisitsSwitchedOff, formatDateTime } from "@/components/visits/VisitsCommon";
import { isVisitsV2Enabled } from "@/lib/visits/visit-model";
import { listVisits, restoreVisits, type VisitListRow } from "@/lib/visits/visits-api";

export default function VisitsPage() {
  const enabled = isVisitsV2Enabled();
  const { isAdmin } = useAuth();
  const [bin, setBin] = useState(false);
  const [rows, setRows] = useState<VisitListRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    listVisits({ inRecycleBin: bin })
      .then((r) => !cancelled && (setRows(r), setError(null)))
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [enabled, bin, reload]);

  if (!enabled) return <VisitsSwitchedOff />;

  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">{bin ? "Visits in the recycle bin" : "Maintenance visits"}</h1>
        <div className="flex gap-2">
          {isAdmin && (
            <Button variant="secondary" size="sm" onClick={() => (setRows(null), setBin((b) => !b))}>
              {bin ? "Back to visits" : "Recycle bin"}
            </Button>
          )}
          {!bin && (
            <Link href="/visits/new" className="inline-flex h-8 items-center rounded-md bg-zinc-900 px-3 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-900">
              New visit
            </Link>
          )}
        </div>
      </div>
      <ErrorNote text={error} />
      {rows === null && !error && <p className="text-sm text-zinc-500">Loading visits…</p>}
      {rows && rows.length === 0 && <p className="text-sm text-zinc-500">No visits.</p>}
      {rows && rows.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
          <table className="min-w-full text-sm" data-testid="visits-table">
            <thead className="bg-zinc-50 text-left text-xs text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th className="px-3 py-2">First Save</th>
                <th className="px-3 py-2">IMEI</th>
                <th className="px-3 py-2">Vehicle</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Technician</th>
                <th className="px-3 py-2">Note</th>
                {bin && <th className="px-3 py-2" />}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-zinc-100 dark:border-zinc-800">
                  <td className="px-3 py-2 whitespace-nowrap">
                    <Link className="underline" href={`/visits/${r.id}`}>{formatDateTime(r.first_saved_at)}</Link>
                  </td>
                  <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">{r.device?.imei ?? "—"}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{r.vehicle?.vehicle_number ?? "—"}</td>
                  <td className="px-3 py-2">
                    {r.is_jordan ? "Jordan Report" : "Normal"} {r.is_test_data && <Badge variant="outline">test data</Badge>}
                  </td>
                  <td className="px-3 py-2"><StatusBadge status={r.status} /></td>
                  <td className="px-3 py-2">{r.technician?.full_name || r.technician?.email || "—"}</td>
                  <td className="max-w-xs truncate px-3 py-2">{r.general_note ?? ""}</td>
                  {bin && (
                    <td className="px-3 py-2">
                      <Button
                        size="xs"
                        variant="secondary"
                        onClick={() =>
                          restoreVisits([r.id])
                            .then(() => setReload((n) => n + 1))
                            .catch((e: Error) => setError(e.message))
                        }
                      >
                        Restore
                      </Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
