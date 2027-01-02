"use client";

import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { FieldShell, inputClass } from "@/components/form/FieldShell";
import { fieldControlAriaProps } from "@/lib/form-validation";

export function BoolField({
  label,
  checked,
  onChange,
  error,
  hint,
  disabled,
  className,
  fieldKey,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  error?: string;
  hint?: string;
  disabled?: boolean;
  className?: string;
  fieldKey?: string;
}) {
  const controlId = useId();
  const errorId = error ? `${controlId}-error` : undefined;
  const hintId = hint && !error ? `${controlId}-hint` : undefined;
  const hasError = Boolean(error);

  return (
    <div className={className} data-field-key={fieldKey}>
      <label
        htmlFor={controlId}
        className={[
          "flex items-center gap-2 rounded-lg border px-3 py-2.5 transition-colors",
          disabled ? "cursor-not-allowed" : "cursor-pointer",
          hasError
            ? "border-bad bg-bad-soft ring-1 ring-bad-line"
            : "border-line bg-subtle",
        ].join(" ")}
      >
        <Checkbox
          id={controlId}
          checked={checked}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          aria-invalid={hasError || undefined}
          aria-describedby={errorId ?? hintId}
        />
        <span
          className={[
            "text-sm",
            hasError ? "text-bad" : "text-ink",
          ].join(" ")}
        >
          {label}
        </span>
      </label>
      {hintId ? (
        <p id={hintId} className="mt-1 text-xs text-ink-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="mt-1 text-xs text-bad"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Yes / No reading that starts as "Not recorded". */
export function RecordedBoolField({
  label,
  value,
  onChange,
  labels = { yes: "Yes", no: "No" },
  error,
  className,
  fieldKey,
}: {
  label: string;
  value: boolean | null;
  onChange: (value: boolean | null) => void;
  labels?: { yes: string; no: string };
  error?: string;
  className?: string;
  fieldKey?: string;
}) {
  const controlId = useId();

  return (
    <FieldShell label={label} error={error} className={className} fieldKey={fieldKey} controlId={controlId}>
      <select
        className={inputClass(error)}
        value={value === null ? "" : String(value)}
        onChange={(e) => onChange(e.target.value === "" ? null : e.target.value === "true")}
        {...fieldControlAriaProps(controlId, error)}
      >
        <option value="">Not recorded</option>
        <option value="true">{labels.yes}</option>
        <option value="false">{labels.no}</option>
      </select>
    </FieldShell>
  );
}
