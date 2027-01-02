/**
 * The visit lifecycle of an issue. The database sets and checks every step (migration 20270102110000);
 * this file reads it, words it and asks for the next step.
 */
import type { Issue } from "@/types/issue";
import { getSupabaseClient } from "@/lib/supabase";
import { toMaintenanceRpcError } from "@/lib/maintenance-record-rpc";

export const VISIT_STATUSES = ["monitoring", "resolved", "closed"] as const;
export type VisitStatus = (typeof VISIT_STATUSES)[number];

export type ClosureType = "auto_edit_window" | "auto_monitoring" | "manual" | "administrative";

export type IssueLifecycle = {
  /** Null: saved before statuses were recorded. */
  visitStatus: VisitStatus | null;
  editWindowEndsAt: string | null;
  monitoringEndsAt: string | null;
  closedAt: string | null;
  closureType: ClosureType | null;
  closureReason: string | null;
  editExceptionEndsAt: string | null;
};

export const VISIT_STATUS_LABELS: Record<VisitStatus | "notRecorded", string> = {
  monitoring: "Monitoring",
  resolved: "Resolved",
  closed: "Closed",
  notRecorded: "No status",
};

export function visitStatusLabel(status: string | null | undefined): string {
  return VISIT_STATUS_LABELS[(status || "notRecorded") as VisitStatus] ?? String(status);
}

type LifecycleState = Partial<Pick<Issue, "jordanReported">> & Partial<IssueLifecycle>;

const after = (iso: string | null | undefined, now: number) => !!iso && new Date(iso).getTime() > now;

/** Until when the record's own technician may edit it. "always" for records without a status. */
export function technicianEditEnd(issue: LifecycleState, now = Date.now()): "always" | string | null {
  if (!issue.visitStatus) return "always";
  const ends = [
    issue.visitStatus === "resolved" && !issue.jordanReported ? issue.editWindowEndsAt : null,
    issue.visitStatus === "monitoring" ? issue.monitoringEndsAt : null,
    issue.editExceptionEndsAt,
  ].filter((end): end is string => after(end, now));
  return ends.sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] ?? null;
}

export type LifecycleAction = "confirm_resolution" | "close" | "administrative_close" | "reopen" | "grant_exception" | "add_update";

/** What an Admin can do next. Order: the usual step first. */
export function adminActions(issue: LifecycleState): LifecycleAction[] {
  if (!issue.visitStatus) return [];
  if (issue.visitStatus === "monitoring") return ["confirm_resolution", "administrative_close"];
  if (!issue.jordanReported) return ["grant_exception"];
  return [issue.visitStatus === "resolved" ? "close" : "reopen", "grant_exception"];
}

export function closureText(type: ClosureType | null | undefined): string {
  switch (type) {
    case "auto_edit_window":
      return "Closed by itself when the 24 hours for editing ended.";
    case "auto_monitoring":
      return "Closed by itself after 30 days in Monitoring. This does not mean the fault was resolved.";
    case "manual":
      return "Closed by an Admin after the resolution was confirmed.";
    case "administrative":
      return "Closed by an Admin without a confirmed resolution.";
    default:
      return "";
  }
}

export type IssueEvent = {
  id: number;
  kind: string;
  note: string | null;
  actorName: string | null;
  at: string;
};

export const EVENT_LABELS: Record<string, string> = {
  first_save: "Visit saved",
  confirm_resolution: "Resolution confirmed",
  manual_close: "Closed",
  administrative_close: "Closed without a confirmed resolution",
  reopen: "Reopened for 30 days of Monitoring",
  auto_close_edit_window: "Closed by itself after 24 hours",
  auto_close_monitoring: "Closed by itself after 30 days of Monitoring",
  grant_exception: "Technician allowed to edit for 24 hours",
  update: "Update",
};

export async function fetchIssueEvents(issueId: string): Promise<IssueEvent[]> {
  const { data, error } = await getSupabaseClient()
    .from("issue_events")
    .select("id,event_kind,note,occurred_at,actor:actor_id(full_name,email)")
    .eq("issue_id", issueId)
    .order("occurred_at", { ascending: false })
    .order("id", { ascending: false });
  if (error) throw new Error(error.message);
  type Actor = { full_name: string | null; email: string | null };
  return (data ?? []).map((row) => {
    const actor = (Array.isArray(row.actor) ? row.actor[0] : row.actor) as Actor | null | undefined;
    return {
      id: row.id as number,
      kind: row.event_kind as string,
      note: row.note as string | null,
      actorName: actor?.full_name?.trim() || actor?.email || null,
      at: row.occurred_at as string,
    };
  });
}

export async function runLifecycleAction(issueId: string, action: LifecycleAction, note?: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc("issue_lifecycle_action", {
    p_issue_id: issueId,
    p_action: action,
    p_note: note?.trim() || null,
  });
  if (error) throw toMaintenanceRpcError(error);
}
