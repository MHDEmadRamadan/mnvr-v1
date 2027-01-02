import { dashboardInput } from "@/components/issues/dashboard-ui";
import type { EntityExistenceTone } from "@/lib/form-entity-hints";

export type FieldShellVariant = "dashboard" | "auth";

const authInput =
  "w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-sm text-ink outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/30";

function ErrorIcon() {
  return (
    <svg
      aria-hidden="true"
      className="mt-0.5 h-3.5 w-3.5 shrink-0"
      viewBox="0 0 20 20"
      fill="currentColor"
    >
      <path
        fillRule="evenodd"
        d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-8-4a1 1 0 00-1 1v4a1 1 0 102 0V7a1 1 0 00-1-1zm0 8a1 1 0 100-2 1 1 0 000 2z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function HintDot({ tone }: { tone: EntityExistenceTone }) {
  return (
    <span
      aria-hidden="true"
      className={[
        "mt-0.5 h-2 w-2 shrink-0 rounded-full",
        tone === "new" ? "bg-ok" : "bg-info",
      ].join(" ")}
    />
  );
}

export function FieldShell({
  label,
  error,
  hint,
  hintTone,
  required,
  children,
  className,
  hideLabel = false,
  fieldKey,
  controlId,
  variant = "dashboard",
}: {
  label: string;
  error?: string;
  hint?: string;
  /** Visual tone for entity existence hints (create form). */
  hintTone?: EntityExistenceTone;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
  hideLabel?: boolean;
  /** Used for scroll-to-error targeting via `[data-field-key]`. */
  fieldKey?: string;
  /** Associates the label with the control (`htmlFor`). */
  controlId?: string;
  variant?: FieldShellVariant;
}) {
  const errorId = controlId && error ? `${controlId}-error` : undefined;
  const hasError = Boolean(error);
  const hintClass =
    hintTone === "new"
      ? "text-ok"
      : hintTone === "existing"
        ? "text-info"
        : "text-ink-muted";

  return (
    <div className={["block", className ?? ""].join(" ")} data-field-key={fieldKey}>
      {hideLabel ? null : (
        <label
          htmlFor={controlId}
          className={[
            "mb-1 flex items-center gap-1 text-xs font-medium",
            hasError ? "text-bad" : variant === "auth"
              ? "text-ink-soft"
              : "text-ink-soft",
          ].join(" ")}
        >
          <span>{label}</span>
          {required ? (
            <span className="text-bad" aria-hidden="true">
              *
            </span>
          ) : null}
          {required ? <span className="sr-only"> (required)</span> : null}
        </label>
      )}
      {children}
      {hint && !error ? (
        <span className={["mt-1 flex items-start gap-1.5 text-xs font-medium", hintClass].join(" ")}>
          {hintTone ? <HintDot tone={hintTone} /> : null}
          <span>{hint}</span>
        </span>
      ) : null}
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="mt-1 flex items-start gap-1 text-xs text-bad"
        >
          <ErrorIcon />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

export function inputClass(hasError?: string, variant: FieldShellVariant = "dashboard") {
  const base = variant === "auth" ? authInput : dashboardInput;
  return [
    base,
    hasError ? "border-bad ring-1 ring-bad-line" : "",
  ].join(" ");
}
