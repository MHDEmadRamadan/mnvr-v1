"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { dashboardPanel } from "@/components/issues/dashboard-ui";
import { useIsCompact } from "@/hooks/useIsCompact";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { ErrorNote, StatusBadge, VisitsSwitchedOff, formatDateTime } from "@/components/visits/VisitsCommon";
import { isVisitsV2Enabled } from "@/lib/visits/visit-model";
import { listVisits, restoreVisits, type VisitListRow } from "@/lib/visits/visits-api";

export default function VisitsPage() {
  const enabled = isVisitsV2Enabled();
  const { isAdmin } = useAuth();
  const compact = useIsCompact();
  const [restoring, setRestoring] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [more, setMore] = useState(false);
  const [bin, setBin] = useState(false);
  const [rows, setRows] = useState<VisitListRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    listVisits({ inRecycleBin: bin })
      .then((r) => !cancelled && (setRows(r.rows), setMore(r.more), setError(null)))
      .catch((e: Error) => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, [enabled, bin, reload]);

  if (!enabled) return <VisitsSwitchedOff />;

  function showOlder() {
    const after = rows?.at(-1);
    if (!after) return;
    setLoadingMore(true);
    listVisits({ inRecycleBin: bin, after })
      // Ignored when the list was replaced in the meantime.
      .then((r) => (setRows((now) => (now?.at(-1) === after ? [...now, ...r.rows] : now)), setMore(r.more), setError(null)))
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoadingMore(false));
  }

  function restore(id: string) {
    setRestoring(id);
    restoreVisits([id])
      .then(() => setReload((n) => n + 1))
      .catch((e: Error) => setError(e.message))
      .finally(() => setRestoring(null));
  }
  const restoreButton = (r: VisitListRow) => (
    <Button size="xs" variant="secondary" disabled={restoring !== null} onClick={() => restore(r.id)}>
      {restoring === r.id ? "Restoring…" : "Restore"}
    </Button>
  );
  const kind = (r: VisitListRow) => (
    <>
      {r.is_jordan ? "Jordan Report" : "Normal"} {r.is_test_data && <Badge variant="outline">test data</Badge>}
    </>
  );
  const technician = (r: VisitListRow) => r.technician?.full_name || r.technician?.email || "—";

  return (
    <div className="space-y-4">
      <PageHeader
        title={bin ? "Visits in the recycle bin" : "Maintenance visits"}
        description={bin ? "Restore a visit to put it back in the list." : "One row for each visit, newest first."}
        actions={
          <>
            {isAdmin && (
              <Button variant="secondary" disabled={loadingMore} onClick={() => (setRows(null), setBin((b) => !b))}>
                {bin ? "Back to visits" : "Recycle bin"}
              </Button>
            )}
            {!bin && <Link href="/visits/new" className={buttonClass()}>New visit</Link>}
          </>
        }
      />
      <ErrorNote text={error} onRetry={() => setReload((n) => n + 1)} />
      {rows === null && !error && <p role="status" className="text-sm text-ink-muted">Loading visits…</p>}
      {rows && rows.length === 0 && (
        <div className={`${dashboardPanel} px-4 py-10 text-center`}>
          <p className="text-sm font-medium text-ink">{bin ? "The recycle bin is empty." : "No visits yet."}</p>
          {!bin && <p className="mt-1 text-sm text-ink-muted">Choose New visit to record the first one.</p>}
        </div>
      )}
      {rows && rows.length > 0 && compact && (
        <ul className="space-y-3" data-testid="visits-cards">
          {rows.map((r) => (
            <li key={r.id} className={`${dashboardPanel} space-y-2 p-4 text-sm`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <Link href={`/visits/${r.id}`} className="min-w-0 break-all py-1 font-mono font-medium text-accent hover:underline">
                  {r.device?.imei ?? "No IMEI"}
                </Link>
                <StatusBadge status={r.status} />
              </div>
              <p className="text-ink-soft">Vehicle {r.vehicle?.vehicle_number ?? "—"} · {kind(r)}</p>
              {r.general_note && <p className="line-clamp-2 break-words text-ink">{r.general_note}</p>}
              <p className="text-xs text-ink-muted">{formatDateTime(r.first_saved_at)} · {technician(r)}</p>
              {bin && restoreButton(r)}
            </li>
          ))}
        </ul>
      )}
      {rows && rows.length > 0 && !compact && (
        <div className={`${dashboardPanel} overflow-x-auto`}>
          <table className="w-full table-fixed text-sm" data-testid="visits-table">
            <thead className="bg-subtle text-left text-xs font-medium text-ink-muted">
              <tr>
                <th scope="col" className="w-40 px-3 py-2.5">First Save</th>
                <th scope="col" className="w-44 px-3 py-2.5">IMEI</th>
                <th scope="col" className="w-32 px-3 py-2.5">Vehicle</th>
                <th scope="col" className="w-28 px-3 py-2.5">Type</th>
                <th scope="col" className="w-28 px-3 py-2.5">Status</th>
                <th scope="col" className="w-32 px-3 py-2.5">Technician</th>
                <th scope="col" className="px-3 py-2.5">Note</th>
                {bin && <th scope="col" className="w-28 px-3 py-2.5"><span className="sr-only">Actions</span></th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line hover:bg-hover">
                  <td className="px-3 py-2.5">
                    <Link className="font-medium text-accent hover:underline" href={`/visits/${r.id}`}>{formatDateTime(r.first_saved_at)}</Link>
                  </td>
                  <td className="break-all px-3 py-2.5 font-mono text-xs">{r.device?.imei ?? "—"}</td>
                  <td className="break-words px-3 py-2.5">{r.vehicle?.vehicle_number ?? "—"}</td>
                  <td className="px-3 py-2.5">{kind(r)}</td>
                  <td className="px-3 py-2.5"><StatusBadge status={r.status} /></td>
                  <td className="break-words px-3 py-2.5">{technician(r)}</td>
                  <td className="px-3 py-2.5" title={r.general_note ?? undefined}><span className="line-clamp-2 break-words">{r.general_note ?? ""}</span></td>
                  {bin && <td className="px-3 py-2.5">{restoreButton(r)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows && rows.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-ink-muted">
          <p>{more ? `Showing the newest ${rows.length} visits.` : `Showing all ${rows.length} visits.`}</p>
          {more && <Button variant="secondary" size="sm" disabled={loadingMore} onClick={showOlder}>{loadingMore ? "Loading…" : "Show older visits"}</Button>}
        </div>
      )}
    </div>
  );
}
