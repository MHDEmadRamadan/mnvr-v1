"use client";

import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { closureLabel, statusLabel, type VisitStatus } from "@/lib/visits/visit-model";

export function VisitsSwitchedOff() {
  return (
    <div className="mx-auto max-w-xl">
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

export function formatDateTime(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function ErrorNote({ text, onRetry }: { text: string | null; onRetry?: () => void }) {
  if (!text) return null;
  return <Alert action={onRetry ? <Button variant="secondary" size="sm" onClick={onRetry}>Try again</Button> : undefined}>{text}</Alert>;
}
