"use client";

import { Icon } from "@/components/ui/icon";
import type { ActiveFilterChip } from "@/lib/issue-filters";

type ActiveFilterChipsProps = {
  chips: ActiveFilterChip[];
  onRemoveChip: (chip: ActiveFilterChip) => void;
  onEditField: (fieldId: ActiveFilterChip["fieldId"]) => void;
};

export function ActiveFilterChips({
  chips,
  onRemoveChip,
  onEditField,
}: ActiveFilterChipsProps) {
  if (chips.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Active filters: ${chips.length}`}>
      {chips.map((chip) => (
        <span
          key={chip.id}
          className="inline-flex max-w-full items-center gap-1 rounded-full border border-line bg-subtle py-1 pl-2.5 pr-1 text-xs text-ink"
        >
          <button
            type="button"
            className="truncate text-left hover:underline"
            onClick={() => onEditField(chip.fieldId)}
            title="Edit filter"
          >
            <span className="font-medium">{chip.label}</span>
            <span className="text-ink-faint">: </span>
            <span>{chip.value}</span>
          </button>
          <button
            type="button"
            className="rounded-full p-1 text-ink-muted hover:bg-line hover:text-ink"
            aria-label={`Remove ${chip.label} ${chip.value}`}
            onClick={() => onRemoveChip(chip)}
          >
            <Icon name="close" className="h-3.5 w-3.5" />
          </button>
        </span>
      ))}
    </div>
  );
}
