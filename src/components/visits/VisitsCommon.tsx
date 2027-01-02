"use client";

import Link from "next/link";
import { dashboardPanel } from "@/components/issues/dashboard-ui";
import { toUserMessage } from "@/lib/user-error";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { closureLabel, statusLabel, type VisitStatus } from "@/lib/visits/visit-model";

export function VisitsSwitchedOff() {
  return (
    <div className="max-w-xl">
      <Alert tone="info" title="Visits (new) is switched off">
        Record and find maintenance visits in <Link className="font-medium underline" href="/issues">Issues</Link>.
      </Alert>
    </div>
  );
}

export function StatusBadge({ status, closureType }: { status: VisitStatus; closureType?: string | null }) {
  const variant = status === "monitoring" ? "warning" : status === "resolved" ? "success" : "default";
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Badge variant={variant}>{statusLabel(status)}</Badge>
      {closureType && <span className="text-xs text-ink-muted">{closureLabel(closureType)}</span>}
    </span>
  );
}

/** Grey bars in place of content that is on its way. */
export function LoadingBlocks({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className={`${dashboardPanel} space-y-3 p-4`}>
      {[0, 1, 2, 3, 4].map((n) => (
        <div key={n} className="h-9 animate-pulse rounded bg-hover" />
      ))}
    </div>
  );
}

export function ErrorNote({ title, text, onRetry }: { title?: string; text: string | null; onRetry?: () => void }) {
  if (!text) return null;
  return <Alert title={title} action={onRetry ? <Button variant="secondary" size="sm" onClick={onRetry}>Try again</Button> : undefined}>{toUserMessage(text)}</Alert>;
}
