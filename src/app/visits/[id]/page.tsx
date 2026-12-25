"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { VisitForm } from "@/components/visits/VisitForm";
import { ErrorNote, StatusBadge, VisitsSwitchedOff, formatDateTime } from "@/components/visits/VisitsCommon";
import {
  SNAPSHOT_FIELDS,
  STORAGE_FIELDS,
  VisitFormError,
  buildVisitPayload,
  formFromSavedVisit,
  formatReading,
  isVisitsV2Enabled,
  visitEditAccess,
  type VisitFormState,
} from "@/lib/visits/visit-model";
import {
  addJordanReportUpdate,
  administrativeClose,
  closeJordanReport,
  confirmJordanResolution,
  getVisitDetail,
  grantEditException,
  loadLookups,
  reopenJordanReport,
  restoreVisits,
  softDeleteVisits,
  updateVisit,
  type VisitDetail,
  type VisitLookups,
} from "@/lib/visits/visits-api";

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="mb-3 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Readings({ rows }: { rows: [string, unknown][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
      {rows.map(([label, value]) => {
        const text = formatReading(value);
        return (
          <div key={label} className="flex justify-between gap-3 border-b border-zinc-50 py-1 dark:border-zinc-800">
            <dt className="text-zinc-500">{label}</dt>
            <dd className={text === "Not Recorded" ? "italic text-zinc-400" : ""}>{text}</dd>
          </div>
        );
      })}
    </dl>
  );
}

export default function VisitDetailPage() {
  const enabled = isVisitsV2Enabled();
  const { id } = useParams<{ id: string }>();
  const { isAdmin, user } = useAuth();
  const [d, setD] = useState<VisitDetail | null>(null);
  const [lookups, setLookups] = useState<VisitLookups | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [updateText, setUpdateText] = useState("");
  const topRef = useRef<HTMLDivElement>(null);

  // Actions sit at the bottom of the page: bring the result message into view.
  useEffect(() => {
    if (notice || error) topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [notice, error]);

  const load = useCallback(() => {
    getVisitDetail(id)
      .then((r) => (setD(r), setError(null)))
      .catch((e: Error) => setError(e.message));
  }, [id]);

  useEffect(() => {
    if (!enabled) return;
    load();
    loadLookups().then(setLookups).catch((e: Error) => setError(e.message));
  }, [enabled, load]);

  if (!enabled) return <VisitsSwitchedOff />;
  if (!d) return <div className="p-4"><ErrorNote text={error} />{!error && <p className="text-sm text-zinc-500">Loading visit…</p>}</div>;

  const v = d.visit;
  const access = visitEditAccess({ isAdmin, userId: user?.id ?? null, visit: v, exceptions: d.exceptions });

  async function run(label: string, fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(label);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function saveEdit(form: VisitFormState) {
    let payload: Record<string, unknown>;
    try {
      payload = buildVisitPayload(form, "update");
    } catch (e) {
      setError(e instanceof VisitFormError ? e.message : String(e));
      return;
    }
    void run("Saved. Status and timers are unchanged.", async () => {
      await updateVisit(v.id, payload);
      setEditing(false);
    });
  }

  const storageByRole = (role: string) => d.storage.find((s) => s.drive_role === role) ?? {};
  const isDeleted = !!v.deleted_at;

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Link href="/visits" className="text-xs text-zinc-500 underline">All visits</Link>
          <h1 className="text-lg font-semibold">
            {v.is_jordan ? "Jordan Report" : "Normal visit"} · <span className="font-mono">{d.device?.imei}</span>
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
            <StatusBadge status={v.status} closureType={v.closure_type} />
            {isDeleted && <Badge variant="danger">In recycle bin</Badge>}
            {Boolean(v.is_test_data) && <Badge variant="outline">test data</Badge>}
          </div>
        </div>
        {!editing && access.canEdit && (
          <Button onClick={() => setEditing(true)} disabled={!lookups}>Edit</Button>
        )}
      </div>
      {!access.canEdit && !isDeleted && <p className="text-xs text-zinc-500">{access.reason}</p>}
      <div ref={topRef} />
      <ErrorNote text={error} />
      {notice && <p className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">{notice}</p>}

      {editing && lookups ? (
        <VisitForm mode="update" initial={formFromSavedVisit(d)} lookups={lookups} busy={busy} onSubmit={saveEdit} onCancel={() => setEditing(false)} />
      ) : (
        <>
          <Card title="Visit">
            <Readings
              rows={[
                ["Vehicle number", d.vehicle?.vehicle_number],
                ["Technician", d.technician?.full_name || d.technician?.email],
                ["First Save", formatDateTime(v.first_saved_at)],
                [v.is_jordan ? "Monitoring ends" : "Editing window ends", formatDateTime(v.is_jordan ? v.monitoring_ends_at : v.edit_window_ends_at)],
                ["Visit kind", v.visit_kind === "rma" ? "RMA" : v.visit_kind === "on_site" ? "On site" : null],
                ["IMR number", v.imr_number],
                ["General note", v.general_note],
                ["Pending actions", v.pending_actions],
                ...(v.closure_reason ? [["Closure reason", v.closure_reason] as [string, unknown]] : []),
              ]}
            />
          </Card>
          <Card title="Device readings at this visit">
            <Readings rows={SNAPSHOT_FIELDS.map(([k, label]) => [label, d.snapshot?.[k]])} />
          </Card>
          {(["os", "recording"] as const).map((role) => (
            <Card key={role} title={role === "os" ? "OS drive" : "Recording drive"}>
              <Readings rows={STORAGE_FIELDS.map(([k, label]) => [label, storageByRole(role)[k]])} />
            </Card>
          ))}
          <Card title="Component issues">
            {d.issues.length === 0 ? (
              <p className="text-sm text-zinc-500">No component issues recorded.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {d.issues.map((i) => (
                  <li key={String(i.id)}>
                    <span className="font-medium">
                      {i.component?.name}
                      {i.issue_slot !== "general" ? ` (${i.issue_slot === "ssd" ? "SSD" : "Partition"})` : ""}
                      {i.other_component_text ? `: ${String(i.other_component_text)}` : ""}
                    </span>{" "}
                    — {formatReading(i.issue)}
                    {i.affected_partition ? ` · ${String(i.affected_partition)} ${formatReading(i.partition_condition)}` : ""}
                    {i.previous_issue_id ? <Badge variant="outline" className="ml-2">repeat of an earlier issue</Badge> : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Actions and replacements">
            <ul className="space-y-1 text-sm">
              {d.actions.map((a) => (
                <li key={String(a.id)}>
                  {a.action_type?.name}
                  {a.firmware_after ? ` (${formatReading(a.firmware_before)} → ${String(a.firmware_after)})` : ""}
                  {a.conversion_to ? ` (${formatReading(a.conversion_from)} → ${String(a.conversion_to)})` : ""}
                  {a.other_text ? `: ${String(a.other_text)}` : ""}
                </li>
              ))}
              {d.replacements.map((r) => (
                <li key={String(r.id)}>
                  Replaced {r.replacement_kind === "entire_mnvr" ? "Entire MNVR" : r.component?.name}
                  {r.part_condition ? ` (${String(r.part_condition)})` : ""}: model {formatReading(r.new_part_model)}, serial{" "}
                  {formatReading(r.new_serial)}
                  {r.new_sim_number ? `, SIM ${String(r.new_sim_number)}` : ""}
                  {r.new_imei ? `, new IMEI ${String(r.new_imei)}` : ""}
                </li>
              ))}
              {d.repaired.length > 0 && <li>Repaired: {d.repaired.map((r) => r.component?.name).join(", ")}</li>}
              {d.actions.length === 0 && d.replacements.length === 0 && <li className="text-zinc-500">No actions recorded.</li>}
            </ul>
          </Card>
        </>
      )}

      {v.is_jordan && (
        <Card title="Jordan Report">
          <Readings
            rows={[
              ["Report link", d.jordan?.report_url],
              ["Reviewed by", d.jordan?.reviewed_by],
              ["Escalation outcome", d.jordan?.escalation_outcome],
              ["Report note", d.jordan?.report_note],
            ]}
          />
          <h3 className="mt-4 text-xs font-semibold text-zinc-500">Updates and Jordan Team responses</h3>
          <ul className="mt-1 space-y-1 text-sm">
            {d.updates.map((u) => (
              <li key={u.id}>
                <span className="text-xs text-zinc-500">{formatDateTime(u.created_at)} · {u.author?.full_name || u.author?.email}</span>
                <div>{u.body}</div>
              </li>
            ))}
            {d.updates.length === 0 && <li className="text-zinc-500">No updates yet.</li>}
          </ul>
          {access.canEdit && (
            <div className="mt-2 flex gap-2">
              <input
                aria-label="New update"
                className="h-9 flex-1 rounded-md border border-zinc-300 px-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                value={updateText}
                onChange={(e) => setUpdateText(e.target.value)}
                placeholder="Add an update or Jordan Team response"
              />
              <Button size="sm" disabled={busy || !updateText.trim()} onClick={() => void run("Update added.", async () => { await addJordanReportUpdate(v.id, updateText); setUpdateText(""); })}>
                Add update
              </Button>
            </div>
          )}
        </Card>
      )}

      {isAdmin && (
        <Card title="Admin actions">
          <div className="flex flex-wrap items-center gap-2">
            {isDeleted ? (
              <Button size="sm" disabled={busy} onClick={() => void run("Restored.", () => restoreVisits([v.id]))}>Restore from recycle bin</Button>
            ) : (
              <>
                {v.is_jordan && v.status === "monitoring" && (
                  <Button size="sm" disabled={busy} onClick={() => void run("Resolution confirmed.", () => confirmJordanResolution(v.id))}>Confirm resolution</Button>
                )}
                {v.is_jordan && v.status === "resolved" && (
                  <Button size="sm" disabled={busy} onClick={() => void run("Report closed.", () => closeJordanReport(v.id))}>Close report</Button>
                )}
                {v.is_jordan && v.status === "closed" && (
                  <Button size="sm" disabled={busy} onClick={() => void run("Reopened for a new 30-day Monitoring period.", () => reopenJordanReport(v.id))}>Reopen report</Button>
                )}
                {(v.status === "resolved" || v.status === "closed") && (
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run("24-hour editing exception granted to the visit's technician.", () => grantEditException(v.id))}>
                    Grant 24-hour edit exception
                  </Button>
                )}
                <Button size="sm" variant="destructive" disabled={busy} onClick={() => void run("Moved to the recycle bin.", () => softDeleteVisits([v.id]))}>Move to recycle bin</Button>
              </>
            )}
          </div>
          {!isDeleted && v.is_jordan && v.status === "monitoring" && (
            <div className="mt-3 flex gap-2">
              <input
                aria-label="Closure reason"
                className="h-9 flex-1 rounded-md border border-zinc-300 px-2 text-sm dark:border-zinc-700 dark:bg-zinc-950"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Closure reason (required)"
              />
              <Button size="sm" variant="destructive" disabled={busy || !reason.trim()} onClick={() => void run("Closed administratively.", () => administrativeClose(v.id, reason))}>
                Close administratively
              </Button>
            </div>
          )}
        </Card>
      )}

      <Card title="Status history">
        <ul className="space-y-1 text-sm">
          {d.events.map((e) => (
            <li key={e.id}>
              <span className="text-xs text-zinc-500">{formatDateTime(e.occurred_at)}</span> · {e.event_kind.replaceAll("_", " ")}:{" "}
              {e.from_status ?? "—"} → {e.to_status}
              {e.reason ? ` (${e.reason})` : ""}
            </li>
          ))}
        </ul>
        {d.exceptions.length > 0 && (
          <p className="mt-2 text-xs text-zinc-500">
            Edit exceptions: {d.exceptions.map((x) => `granted ${formatDateTime(x.granted_at)}, ends ${formatDateTime(x.expires_at)}`).join("; ")}
          </p>
        )}
      </Card>
    </div>
  );
}
