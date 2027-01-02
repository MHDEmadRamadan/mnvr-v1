"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button, buttonClass } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { dashboardInput, dashboardPanel, dashboardSelect } from "@/components/issues/dashboard-ui";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { Alert } from "@/components/ui/alert";
import { Icon } from "@/components/ui/icon";
import { useIsCompact } from "@/hooks/useIsCompact";
import { formatDisplayDate } from "@/components/data-table/cells";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { ErrorNote, LoadingBlocks, StatusBadge, VisitsSwitchedOff } from "@/components/visits/VisitsCommon";
import { isVisitsV2Enabled, statusLabel, type VisitStatus } from "@/lib/visits/visit-model";
import { listVisits, restoreVisits, type VisitListRow } from "@/lib/visits/visits-api";

const STATUSES: VisitStatus[] = ["monitoring", "resolved", "closed"];

function VisitsList() {
  const enabled = isVisitsV2Enabled();
  const { isAdmin } = useAuth();
  const compact = useIsCompact();
  const [restoring, setRestoring] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [more, setMore] = useState(false);
  // The address holds the filters, so the list looks the same after opening a visit and coming back.
  const params = useSearchParams();
  const bin = isAdmin && params.get("bin") === "1";
  const status: VisitStatus | "" = STATUSES.find((s) => s === params.get("status")) ?? "";
  const text = params.get("q") ?? "";
  const [search, setSearch] = useState(text);
  const typed = useDebouncedValue(search.trim());
  const applied = useRef(text);
  /** Counts the lists asked for, so a late answer for an earlier one can be told apart. */
  const current = useRef(0);
  const [loading, setLoading] = useState(true);
  const [tooBroad, setTooBroad] = useState(false);
  const filtered = text !== "" || status !== "";
  const [rows, setRows] = useState<VisitListRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const show = useCallback(
    (next: { q?: string; status?: string; bin?: boolean }) => {
      const all = { q: text, status, bin, ...next };
      const query = new URLSearchParams({ ...(all.q && { q: all.q }), ...(all.status && { status: all.status }), ...(all.bin && { bin: "1" }) }).toString();
      window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
    },
    [text, status, bin],
  );

  useEffect(() => {
    if (typed === applied.current) return;
    applied.current = typed;
    show({ q: typed });
  }, [typed, show]);

  // The address changed some other way, such as by the menu: the search box follows.
  useEffect(() => {
    if (text === applied.current) return;
    applied.current = text;
    setSearch(text);
  }, [text]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    current.current += 1;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading when the filters change
    setLoading(true);
    listVisits({ inRecycleBin: bin, search: text, status })
      .then((r) => !cancelled && (setRows(r.rows), setMore(r.more), setTooBroad(r.tooBroad), setError(null)))
      .catch((e: Error) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [enabled, bin, reload, text, status]);

  if (!enabled) return <VisitsSwitchedOff />;

  function showOlder() {
    const after = rows?.at(-1);
    if (!after) return;
    setLoadingMore(true);
    const list = current.current;
    // Ignored when the list was replaced in the meantime.
    const still = () => current.current === list;
    listVisits({ inRecycleBin: bin, search: text, status, after })
      .then((r) => still() && (setRows((now) => [...(now ?? []), ...r.rows]), setMore(r.more), setError(null)))
      .catch((e: Error) => still() && setError(e.message))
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
        title={bin ? "Visits in the Recycle Bin" : "Earlier visits"}
        description={bin ? "Restore a visit to put it back in the list." : "Visits recorded before Issues held the whole workflow. Record new visits in Issues."}
        actions={
          <>
            {isAdmin && (
              <Button variant="secondary" disabled={loadingMore} onClick={() => (setRows(null), show({ bin: !bin }))}>
                {bin ? "Back to visits" : "Recycle Bin"}
              </Button>
            )}
            {!bin && <Link href="/issues" className={buttonClass("secondary")}>Go to Issues</Link>}
          </>
        }
      />
      <div className={`${dashboardPanel} flex flex-wrap gap-3 p-3 sm:p-4`}>
        <div className="relative min-w-0 flex-1 basis-60">
          <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint" />
          <input
            type="search"
            aria-label="Search visits"
            placeholder="Search vehicle or IMEI"
            className={`${dashboardInput} pl-9`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select aria-label="Status" className={`${dashboardSelect} basis-44 sm:w-44 sm:flex-none`} value={status} onChange={(e) => show({ status: e.target.value })}>
          <option value="">Any status</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>{statusLabel(s)}</option>
          ))}
        </select>
      </div>
      <ErrorNote
        title={rows ? "The list may be out of date" : "Visits could not be loaded"}
        text={error}
        onRetry={() => setReload((n) => n + 1)}
      />
      {tooBroad && !error && <Alert tone="warn">Many numbers contain “{text}”, so some visits are not listed. Type more of the number.</Alert>}
      {rows === null && !error && <LoadingBlocks label="Loading visits" />}
      {rows && rows.length === 0 && !error && (
        <div className={`${dashboardPanel} px-4 py-10 text-center`}>
          <p className="text-sm font-semibold text-ink">
            {filtered ? "No visits match" : bin ? "Recycle Bin is empty" : "No visits yet"}
          </p>
          {filtered ? (
            <Button variant="secondary" size="sm" className="mt-4" onClick={() => (setSearch(""), show({ q: "", status: "" }))}>Show all visits</Button>
          ) : (
            !bin && <p className="mt-1.5 text-sm text-ink-muted">Record new visits in Issues.</p>
          )}
        </div>
      )}
      {rows && rows.length > 0 && compact && (
        <ul className="space-y-3" data-testid="visits-cards" aria-busy={loading}>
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
              <p className="text-xs text-ink-muted">{formatDisplayDate(r.first_saved_at)} · {technician(r)}</p>
              {bin && restoreButton(r)}
            </li>
          ))}
        </ul>
      )}
      {rows && rows.length > 0 && !compact && (
        <div className={`${dashboardPanel} overflow-x-auto`}>
          <table aria-busy={loading} className={`w-full table-fixed text-sm ${loading ? "opacity-60" : ""}`} data-testid="visits-table">
            <thead className="bg-subtle text-left text-xs font-medium text-ink-muted">
              <tr>
                <th scope="col" className="w-48 px-3 py-2.5">First saved</th>
                <th scope="col" className="w-44 px-3 py-2.5">IMEI</th>
                <th scope="col" className="w-32 px-3 py-2.5">Vehicle</th>
                <th scope="col" className="w-36 px-3 py-2.5">Type</th>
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
                    <Link className="whitespace-nowrap font-medium text-accent hover:underline" href={`/visits/${r.id}`}>{formatDisplayDate(r.first_saved_at)}</Link>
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
          <p>{more ? `Showing the newest ${rows.length} visits.` : `Showing all ${rows.length} visits${filtered ? " that match" : ""}.`}</p>
          {more && <Button variant="secondary" size="sm" disabled={loadingMore || loading} onClick={showOlder}>{loadingMore ? "Loading…" : "Show older visits"}</Button>}
        </div>
      )}
    </div>
  );
}

export default function VisitsPage() {
  return (
    <Suspense fallback={<LoadingBlocks label="Loading visits" />}>
      <VisitsList />
    </Suspense>
  );
}
