"use client";

import type { AnalyticsTrust } from "@/types/analytics";

const LABELS: Record<AnalyticsTrust, string> = {
  trusted: "Exact",
  caveat: "See note",
  directional: "Estimate",
};

const CLASSES: Record<AnalyticsTrust, string> = {
  trusted:
    "border-ok-line bg-ok-soft text-ok",
  caveat:
    "border-warn-line bg-warn-soft text-warn",
  directional:
    "border-info-line bg-info-soft text-info",
};

export function AnalyticsTrustBadge({
  trust,
  note,
}: {
  trust: AnalyticsTrust;
  note?: string;
}) {
  // Exact numbers need no badge; only a number that has to be read with care gets one.
  if (trust === "trusted") return null;
  return (
    <span
      className={[
        "inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium",
        CLASSES[trust],
      ].join(" ")}
      title={note ?? LABELS[trust]}
    >
      <span className="truncate">{LABELS[trust]}</span>
    </span>
  );
}
