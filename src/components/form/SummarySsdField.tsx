"use client";

import { useId, useMemo, useState } from "react";
import { FieldShell, inputClass } from "@/components/form/FieldShell";
import { fieldControlAriaProps } from "@/lib/form-validation";
import {
  formatSummarySsd,
  knownSummaryLabel,
  KNOWN_SUMMARY_SSD_OPTIONS,
  parseSummarySsd,
  type KnownSummarySsdKind,
  type SummarySsdEntry,
} from "@/lib/summary-ssd";

type SummarySsdFieldProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  required?: boolean;
  className?: string;
  fieldKey?: string;
};

type DraftKind = KnownSummarySsdKind | "other";

function entryKey(entry: SummarySsdEntry, index: number): string {
  if (entry.kind === "raw") return `raw-${index}`;
  if (entry.kind === "other") return `other-${index}-${entry.name}`;
  return entry.kind;
}

export function SummarySsdField({
  label,
  value,
  onChange,
  error,
  required,
  className,
  fieldKey,
}: SummarySsdFieldProps) {
  const controlId = useId();
  const entries = useMemo(() => parseSummarySsd(value), [value]);
  const [adding, setAdding] = useState(false);
  const [draftKind, setDraftKind] = useState<DraftKind>("crc");
  const [draftValue, setDraftValue] = useState("");
  const [draftName, setDraftName] = useState("");

  const usedKnown = new Set(
    entries.filter((e): e is Extract<SummarySsdEntry, { kind: KnownSummarySsdKind }> =>
      e.kind === "crc" || e.kind === "ata" || e.kind === "maxTemp" || e.kind === "badBlock",
    ).map((e) => e.kind),
  );

  const availableKinds = KNOWN_SUMMARY_SSD_OPTIONS.filter(
    (o) => o.kind === "other" || !usedKnown.has(o.kind),
  );

  function commit(next: SummarySsdEntry[]) {
    onChange(formatSummarySsd(next));
  }

  function updateEntry(index: number, patch: Partial<SummarySsdEntry>) {
    const next = entries.map((e, i) => {
      if (i !== index) return e;
      return { ...e, ...patch } as SummarySsdEntry;
    });
    commit(next);
  }

  function removeEntry(index: number) {
    commit(entries.filter((_, i) => i !== index));
  }

  function addEntry() {
    let entry: SummarySsdEntry | null = null;
    if (draftKind === "other") {
      const name = draftName.trim();
      const val = draftValue.trim();
      if (!name && !val) return;
      entry = { kind: "other", name: name || "Other", value: val };
    } else {
      const val = draftValue.trim();
      if (!val) return;
      entry = { kind: draftKind, value: val };
    }
    commit([...entries, entry]);
    setDraftValue("");
    setDraftName("");
    setAdding(false);
    const remaining = availableKinds.filter((o) => o.kind !== draftKind);
    setDraftKind((remaining[0]?.kind as DraftKind) ?? "other");
  }

  return (
    <FieldShell
      label={label}
      error={error}
      required={required}
      className={className}
      fieldKey={fieldKey}
      controlId={controlId}
    >
      <div className="space-y-2" {...fieldControlAriaProps(controlId, error)}>
        {entries.length === 0 && !adding ? (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">No SSD issues recorded.</p>
        ) : null}

        <ul className="space-y-2">
          {entries.map((entry, index) => (
            <li
              key={entryKey(entry, index)}
              className="flex flex-wrap items-end gap-2 rounded-lg border border-zinc-200/80 bg-zinc-50/50 p-2 dark:border-zinc-800 dark:bg-zinc-900/40"
            >
              {entry.kind === "raw" ? (
                <label className="min-w-[10rem] flex-1 text-xs">
                  <span className="mb-1 block font-medium text-zinc-500">Legacy note</span>
                  <input
                    className={inputClass(error)}
                    value={entry.text}
                    onChange={(e) => updateEntry(index, { text: e.target.value })}
                  />
                </label>
              ) : entry.kind === "other" ? (
                <>
                  <label className="min-w-[8rem] flex-1 text-xs">
                    <span className="mb-1 block font-medium text-zinc-500">Issue name</span>
                    <input
                      className={inputClass(error)}
                      value={entry.name}
                      onChange={(e) => updateEntry(index, { name: e.target.value })}
                    />
                  </label>
                  <label className="min-w-[6rem] flex-1 text-xs">
                    <span className="mb-1 block font-medium text-zinc-500">Value</span>
                    <input
                      className={inputClass(error)}
                      value={entry.value}
                      onChange={(e) => updateEntry(index, { value: e.target.value })}
                    />
                  </label>
                </>
              ) : (
                <label className="min-w-[8rem] flex-1 text-xs">
                  <span className="mb-1 block font-medium text-zinc-500">
                    {knownSummaryLabel(entry.kind)}
                    {entry.kind === "maxTemp" ? " (°C)" : ""}
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    className={inputClass(error)}
                    value={entry.value}
                    onChange={(e) => updateEntry(index, { value: e.target.value })}
                  />
                </label>
              )}
              <button
                type="button"
                className="rounded-md px-2 py-1.5 text-xs font-medium text-zinc-500 hover:bg-zinc-200/80 hover:text-zinc-800 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                onClick={() => removeEntry(index)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>

        {adding ? (
          <div className="flex flex-wrap items-end gap-2 rounded-lg border border-dashed border-zinc-300 p-2 dark:border-zinc-700">
            <label className="min-w-[9rem] text-xs">
              <span className="mb-1 block font-medium text-zinc-500">Issue type</span>
              <select
                className={inputClass(error)}
                value={draftKind}
                onChange={(e) => setDraftKind(e.target.value as DraftKind)}
              >
                {availableKinds.map((o) => (
                  <option key={o.kind} value={o.kind}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            {draftKind === "other" ? (
              <label className="min-w-[8rem] flex-1 text-xs">
                <span className="mb-1 block font-medium text-zinc-500">Issue name</span>
                <input
                  className={inputClass(error)}
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="e.g. Reallocated sectors"
                />
              </label>
            ) : null}
            <label className="min-w-[6rem] flex-1 text-xs">
              <span className="mb-1 block font-medium text-zinc-500">
                {draftKind === "maxTemp" ? "Value (°C)" : "Value"}
              </span>
              <input
                className={inputClass(error)}
                type={draftKind === "other" ? "text" : "number"}
                inputMode={draftKind === "other" ? "text" : "decimal"}
                value={draftValue}
                onChange={(e) => setDraftValue(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="rounded-md bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
              onClick={addEntry}
            >
              Add
            </button>
            <button
              type="button"
              className="rounded-md px-2 py-1.5 text-xs font-medium text-zinc-500 hover:bg-zinc-200/80 dark:hover:bg-zinc-800"
              onClick={() => {
                setAdding(false);
                setDraftValue("");
                setDraftName("");
              }}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="rounded-md border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-900"
            onClick={() => {
              setAdding(true);
              setDraftKind((availableKinds[0]?.kind as DraftKind) ?? "other");
            }}
            disabled={availableKinds.length === 0}
          >
            + Add Issue
          </button>
        )}
      </div>
    </FieldShell>
  );
}
