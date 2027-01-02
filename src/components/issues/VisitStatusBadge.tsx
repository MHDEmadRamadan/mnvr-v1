import { Badge } from "@/components/ui/badge";
import { visitStatusLabel, type VisitStatus } from "@/lib/issues/lifecycle";

const TONE = { monitoring: "warning", resolved: "success", closed: "default" } as const;

/** Monitoring, Resolved or Closed. Older records have no status, which is said and not guessed. */
export function VisitStatusBadge({ status }: { status: VisitStatus | null | undefined }) {
  if (!status) {
    return (
      <span className="whitespace-nowrap text-xs text-ink-muted" title="Saved before visit statuses were recorded">
        {visitStatusLabel(null)}
      </span>
    );
  }
  return <Badge variant={TONE[status]}>{visitStatusLabel(status)}</Badge>;
}
