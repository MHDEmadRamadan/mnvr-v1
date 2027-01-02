"use client";

import { VISIT_STATUS_LABELS, VISIT_STATUSES, type VisitStatus } from "@/lib/issues/lifecycle";

const TABS: { value: "" | VisitStatus; label: string }[] = [
  { value: "", label: "All" },
  ...VISIT_STATUSES.map((value) => ({ value, label: VISIT_STATUS_LABELS[value] })),
];

/** One tap to the visits that still need someone. */
export function VisitStatusTabs({ value, onChange }: { value: string; onChange: (next: "" | VisitStatus) => void }) {
  return (
    <div role="group" aria-label="Visit status" className="flex gap-1 overflow-x-auto border-b border-line px-3 sm:px-4">
      {TABS.map((tab) => {
        const active = value === tab.value;
        return (
          <button
            key={tab.label}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(tab.value)}
            className={`-mb-px shrink-0 border-b-2 px-3 py-3 text-sm font-medium ${
              active ? "border-accent text-accent" : "border-transparent text-ink-muted hover:text-ink"
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
