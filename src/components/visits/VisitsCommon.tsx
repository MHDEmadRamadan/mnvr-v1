"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { closureLabel, statusLabel, type VisitStatus } from "@/lib/visits/visit-model";

export function VisitsSwitchedOff() {
  return (
    <div className="mx-auto max-w-xl rounded-lg border border-zinc-200 bg-white p-6 text-sm dark:border-zinc-800 dark:bg-zinc-900">
      <h1 className="text-base font-semibold">Visits (new) is switched off</h1>
      <p className="mt-2 text-zinc-600 dark:text-zinc-300">
        The visit-centric screens are behind the <code>NEXT_PUBLIC_VISITS_V2</code> switch. The current{" "}
        <Link className="underline" href="/issues">Issues</Link> screens keep working.
      </p>
    </div>
  );
}

export function StatusBadge({ status, closureType }: { status: VisitStatus; closureType?: string | null }) {
  const variant = status === "monitoring" ? "warning" : status === "resolved" ? "success" : "default";
  return (
    <span className="inline-flex items-center gap-2">
      <Badge variant={variant}>{statusLabel(status)}</Badge>
      {closureType && <span className="text-xs text-zinc-500">{closureLabel(closureType)}</span>}
    </span>
  );
}

export function formatDateTime(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString();
}

export function ErrorNote({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
      {text}
    </p>
  );
}
