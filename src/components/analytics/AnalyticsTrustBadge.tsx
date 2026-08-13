"use client";

import type { AnalyticsTrust } from "@/types/analytics";

const LABELS: Record<AnalyticsTrust, string> = {
  trusted: "Trusted",
  caveat: "Trusted with caveat",
  directional: "Directional",
};

const CLASSES: Record<AnalyticsTrust, string> = {
  trusted:
    "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200",
  caveat:
    "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100",
  directional:
    "border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-100",
};

const MARK: Record<AnalyticsTrust, string> = {
  trusted: "✓",
  caveat: "⚠",
  directional: "△",
};

export function AnalyticsTrustBadge({
  trust,
  note,
}: {
  trust: AnalyticsTrust;
  note?: string;
}) {
  return (
    <span
      className={[
        "inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium",
        CLASSES[trust],
      ].join(" ")}
      title={note ?? LABELS[trust]}
    >
      <span aria-hidden>{MARK[trust]}</span>
      <span className="truncate">{LABELS[trust]}</span>
    </span>
  );
}
