"use client";

import { useCallback, useEffect, useState } from "react";
import type { Issue } from "@/types/issue";
import { useAuth } from "@/contexts/AuthContext";
import { formatDisplayDate } from "@/components/data-table/cells";
import { VisitStatusBadge } from "@/components/issues/VisitStatusBadge";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { dashboardInput } from "@/components/issues/dashboard-ui";
import { fetchDeviceVisits } from "@/lib/issues-api";
import {
  adminActions,
  closureText,
  EVENT_LABELS,
  fetchIssueEvents,
  runLifecycleAction,
  technicianEditEnd,
  type IssueEvent,
  type LifecycleAction,
} from "@/lib/issues/lifecycle";
import { toUserMessage } from "@/lib/user-error";

const ACTIONS: Record<Exclude<LifecycleAction, "add_update">, { button: string; title: string; text: string; done: string }> = {
  confirm_resolution: {
    button: "Confirm resolution",
    title: "Confirm that the fault is resolved?",
    text: "The visit becomes Resolved, and its technician can edit it only if you allow it. You close it afterwards.",
    done: "Resolution confirmed",
  },
  close: {
    button: "Close visit",
    title: "Close this visit?",
    text: "The resolution was confirmed. You can reopen the visit later if the fault returns.",
    done: "Visit closed",
  },
  administrative_close: {
    button: "Close without resolution",
    title: "Close without a confirmed resolution?",
    text: "The visit becomes Closed, not Resolved. Your reason is kept with it.",
    done: "Visit closed",
  },
  reopen: {
    button: "Reopen",
    title: "Reopen this visit?",
    text: "It returns to Monitoring for a new period of 30 days, and its technician can edit it again.",
    done: "Visit reopened",
  },
  grant_exception: {
    button: "Allow editing for 24 hours",
    title: "Let the technician edit this visit?",
    text: "The technician who created it can edit it for 24 hours from now. Its status stays the same.",
    done: "The technician can edit for 24 hours",
  },
};

function nextStep(issue: Issue): string {
  if (!issue.visitStatus) return "This record was saved before visit statuses were recorded.";
  if (issue.visitStatus === "monitoring") {
    return `Waiting for a solution from the Jordan team. Closes by itself on ${formatDisplayDate(issue.monitoringEndsAt ?? "")} unless an Admin acts first.`;
  }
  if (issue.visitStatus === "closed") return closureText(issue.closureType);
  return issue.jordanReported
    ? "The resolution is confirmed. An Admin closes the visit."
    : `Closes by itself on ${formatDisplayDate(issue.editWindowEndsAt ?? "")}, 24 hours after the first save.`;
}

/** Status, next step and history of one visit, with the steps this person may take. */
export function VisitLifecycle({ issue, onChanged }: { issue: Issue; onChanged?: (message: string) => void }) {
  const { isAdmin, profile } = useAuth();
  const [events, setEvents] = useState<IssueEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState<Exclude<LifecycleAction, "add_update"> | null>(null);
  const [reason, setReason] = useState("");
  const [update, setUpdate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    let current = true;
    fetchIssueEvents(issue.id).then(
      (rows) => current && (setEvents(rows), setFailed(false)),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [issue.id]);
  // The status fields change when someone else acts on the visit, so the history is read again.
  useEffect(load, [load, issue.visitStatus, issue.editExceptionEndsAt, issue.monitoringEndsAt]);

  const run = async (action: LifecycleAction, note: string | undefined, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await runLifecycleAction(issue.id, action, note);
      setAsking(null);
      setReason("");
      if (action === "add_update") setUpdate("");
      load();
      onChanged?.(done);
    } catch (e) {
      setError(toUserMessage(e, "The visit could not be changed. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const editEnd = technicianEditEnd(issue);
  const mine = !!issue.createdById && issue.createdById === profile?.id;
  const actions = isAdmin ? adminActions(issue) : [];
  const canUpdate = !!issue.visitStatus && issue.jordanReported && (isAdmin || (mine && editEnd !== null));
  const needsReason = asking === "administrative_close";

  return (
    <section aria-label="Visit status" className="rounded-lg border border-line bg-surface">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-ink-soft">Visit status</h3>
          <VisitStatusBadge status={issue.visitStatus} />
        </div>
        <p className="text-sm text-ink">{nextStep(issue)}</p>
        {issue.closureReason ? <p className="break-words text-sm text-ink">Reason: {issue.closureReason}</p> : null}
        {issue.visitStatus && editEnd !== "always" ? (
          <p className="text-sm text-ink-muted">
            {editEnd
              ? `${mine ? "You" : "The technician"} can edit it until ${formatDisplayDate(editEnd)}.`
              : `${mine && !isAdmin ? "You" : "The technician"} can no longer edit it.${isAdmin ? "" : " An Admin can allow editing for 24 hours."}`}
          </p>
        ) : null}
        {actions.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {actions.map((action, i) => (
              <Button key={action} size="sm" variant={i === 0 && action !== "grant_exception" ? "default" : "secondary"} onClick={() => (setError(null), setAsking(action as typeof asking))}>
                {ACTIONS[action as keyof typeof ACTIONS].button}
              </Button>
            ))}
          </div>
        ) : null}
        {error && !asking ? <Alert title="Not saved">{error}</Alert> : null}
      </div>

      {canUpdate ? (
        <div className="space-y-2 border-t border-line p-4">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink-soft">Update or answer from the Jordan team</span>
            <textarea rows={2} maxLength={4000} className={`${dashboardInput} h-auto py-2`} value={update} onChange={(e) => setUpdate(e.target.value)} />
          </label>
          <Button size="sm" variant="secondary" disabled={busy || !update.trim()} onClick={() => void run("add_update", update, "Update added")}>
            Add update
          </Button>
        </div>
      ) : null}

      {failed ? (
        <div className="border-t border-line p-4">
          <Alert title="The history could not be loaded" action={<Button size="sm" variant="secondary" onClick={load}>Try again</Button>} />
        </div>
      ) : events && events.length > 0 ? (
        <div className="border-t border-line p-4">
          <h4 className="mb-2 text-xs font-medium text-ink-muted">History</h4>
          <ol className="space-y-2.5">
            {events.map((event) => (
              <li key={event.id} className="text-sm">
                <p className="font-medium text-ink">{EVENT_LABELS[event.kind] ?? event.kind}</p>
                {event.note ? <p className="whitespace-pre-wrap break-words text-ink-soft">{event.note}</p> : null}
                <p className="text-xs text-ink-muted">
                  {formatDisplayDate(event.at)}
                  {event.actorName ? `, by ${event.actorName}` : ""}
                </p>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      <Dialog
        open={asking !== null}
        onClose={() => (busy ? undefined : setAsking(null))}
        title={asking ? ACTIONS[asking].title : ""}
        description={asking ? ACTIONS[asking].text : undefined}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button
              disabled={busy || (needsReason && !reason.trim())}
              onClick={() => asking && void run(asking, needsReason ? reason : undefined, ACTIONS[asking].done)}
            >
              {busy ? "Saving…" : asking ? ACTIONS[asking].button : ""}
            </Button>
          </div>
        }
      >
        {needsReason || error ? (
          <div className="space-y-3">
            {needsReason ? (
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-ink-soft">Reason for closing (required)</span>
                <textarea rows={3} maxLength={4000} className={`${dashboardInput} h-auto py-2`} value={reason} onChange={(e) => setReason(e.target.value)} />
              </label>
            ) : null}
            {error ? <Alert title="Not saved">{error}</Alert> : null}
          </div>
        ) : null}
      </Dialog>
    </section>
  );
}

/** Every visit of the same device, newest first, so a returning fault is seen at once. */
export function DeviceVisits({ issue, onOpen }: { issue: Issue; onOpen?: (issue: Issue) => void }) {
  const [state, setState] = useState<{ id: string; visits: Issue[]; total: number } | "failed" | null>(null);
  const load = useCallback(() => {
    let current = true;
    fetchDeviceVisits(issue.deviceId, issue.id).then(
      (r) => current && setState({ id: issue.id, ...r }),
      () => current && setState("failed"),
    );
    return () => {
      current = false;
    };
  }, [issue.deviceId, issue.id]);
  useEffect(load, [load]);

  const ready = state !== null && state !== "failed" && state.id === issue.id ? state : null;
  return (
    <section aria-label="Other visits of this device" className="rounded-lg border border-line bg-surface">
      <h3 className="border-b border-line px-4 py-3 text-sm font-semibold text-ink-soft">
        Other visits of this device{ready && ready.total > 0 ? ` (${ready.total})` : ""}
      </h3>
      {state === "failed" ? (
        <div className="p-4">
          <Alert title="The other visits could not be loaded" action={<Button size="sm" variant="secondary" onClick={load}>Try again</Button>} />
        </div>
      ) : !ready ? (
        <p role="status" className="p-4 text-sm text-ink-muted">Loading visits…</p>
      ) : ready.visits.length === 0 ? (
        <p className="p-4 text-sm text-ink-muted">This is the only visit recorded for this device.</p>
      ) : (
        <ul className="divide-y divide-line">
          {ready.visits.map((visit) => (
            <li key={visit.id}>
              <button type="button" disabled={!onOpen} onClick={() => onOpen?.(visit)} className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-3 text-left text-sm hover:bg-subtle">
                <span className="min-w-0">
                  <span className="block font-medium text-ink">{visit.issueType || "No issue type"}</span>
                  <span className="block text-xs text-ink-muted">
                    {formatDisplayDate(visit.createdAt)}
                    {visit.vehicleNumber ? `, vehicle ${visit.vehicleNumber}` : ""}
                  </span>
                </span>
                <VisitStatusBadge status={visit.visitStatus} />
              </button>
            </li>
          ))}
          {ready.total > ready.visits.length ? (
            <li className="px-4 py-3 text-xs text-ink-muted">The newest {ready.visits.length} are shown. Filter the list by this IMEI to see all.</li>
          ) : null}
        </ul>
      )}
    </section>
  );
}
