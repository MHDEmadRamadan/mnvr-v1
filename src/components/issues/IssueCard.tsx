import type { Issue } from "@/types/issue";
import { VisitStatusBadge } from "@/components/issues/VisitStatusBadge";
import { describeRecycleBinDaysRemaining, recycleBinDaysRemaining } from "@/lib/issues/recycle-bin-retention";
import { formatDisplayDate, RepeatCountBadge, sanitizeText, StatusPill } from "@/components/data-table/cells";

/** One record on a phone or upright tablet: which vehicle and device, what is wrong, who and when. "View" has the rest. */
export function IssueCard({ issue }: { issue: Issue }) {
  const faults = [issue.motherboardIssue, issue.pmmIssue, issue.ssdIssue, issue.otherIssue]
    .map(sanitizeText)
    .filter((v) => v !== "—" && v.toLowerCase() !== "no issue");
  const description = sanitizeText(issue.description);

  return (
    <div className="space-y-1.5 text-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-words text-base font-semibold text-ink">{sanitizeText(issue.vehicleNumber)}</p>
        <StatusPill value={sanitizeText(issue.issueType)} variant="issue" />
      </div>
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink-soft">
        {issue.visitStatus ? <VisitStatusBadge status={issue.visitStatus} /> : null}
        <span className="break-all font-mono text-xs">{sanitizeText(issue.deviceImei)}</span>
        {(issue.repeatCount ?? 1) > 1 ? <RepeatCountBadge count={issue.repeatCount} /> : null}
        {issue.jordanReported ? <span className="text-xs text-info">Reported to Jordan</span> : null}
      </p>
      {faults.length > 0 ? <p className="break-words font-medium text-ink">{faults.join(" · ")}</p> : null}
      {description !== "—" ? <p className="line-clamp-2 break-words text-ink-soft">{description}</p> : null}
      <p className="text-xs text-ink-muted">
        {issue.deletedAt ? "Created " : ""}
        {formatDisplayDate(issue.createdAt)}
        {issue.createdByName ? `, by ${issue.createdByName}` : ""}
      </p>
      {issue.deletedAt ? (
        <p className="text-xs text-ink-muted">
          Deleted {formatDisplayDate(issue.deletedAt)}
          {issue.deletedByName ? `, by ${issue.deletedByName}` : ""}
          <span className="whitespace-nowrap font-medium text-warn"> · {describeRecycleBinDaysRemaining(recycleBinDaysRemaining(issue.deletedAt, new Date()))}</span>
        </p>
      ) : null}
    </div>
  );
}

export const ISSUE_CARD_SORTS = [
  { label: "Newest first", sort: { key: "createdAt", direction: "desc" as const } },
  { label: "Oldest first", sort: { key: "createdAt", direction: "asc" as const } },
  { label: "Vehicle A to Z", sort: { key: "vehicleNumber", direction: "asc" as const } },
  { label: "Most repeats first", sort: { key: "repeatCount", direction: "desc" as const } },
];

/** Records leave the bin 30 days after deletion, so the oldest deletion is the next to go. */
export const RECYCLE_BIN_CARD_SORTS = [
  { label: "Last deleted first", sort: { key: "deletedAt", direction: "desc" as const } },
  { label: "Removed soonest first", sort: { key: "deletedAt", direction: "asc" as const } },
  { label: "Vehicle A to Z", sort: { key: "vehicleNumber", direction: "asc" as const } },
];
