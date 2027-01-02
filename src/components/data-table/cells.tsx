"use client";

import type { ReactNode } from "react";
import { formatJordanTooltip } from "@/lib/issues/jordan-tooltip";
import { repeatCountTone } from "@/lib/issues/repeat-count";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function EmptyCell() {
  return (
    <span className="text-ink-faint">—</span>
  );
}

export function NotRecorded() {
  return (
    <span className="text-xs italic text-ink-faint">
      Not recorded
    </span>
  );
}

export function VisitUnknown() {
  return (
    <span
      title="Older visits shared one set of readings. Open the record to see the stored values."
      className="inline-flex items-center rounded-md bg-warn-soft px-1.5 py-0.5 text-xs font-normal text-warn ring-1 ring-warn-line"
    >
      Visit unknown
    </span>
  );
}

export function CellWrap({ children }: { children: ReactNode }) {
  if (children === "—" || children === null || children === undefined) {
    return <EmptyCell />;
  }
  return <span className="block truncate">{children}</span>;
}

export function formatDisplayDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** The day alone, in the same style as formatDisplayDate. */
export function formatDisplayDay(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function sanitizeText(value: string | null | undefined): string {
  if (value === null || value === undefined || String(value).trim() === "") return "—";
  const t = value.trim();
  if (UUID_PATTERN.test(t)) return "—";
  return t;
}

export function formatCount(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return value.toLocaleString();
}

type Tone = "ok" | "warn" | "bad" | "neutral";

const TONE: Record<Tone, string> = {
  ok: "bg-ok-soft text-ok ring-1 ring-ok-line",
  warn: "bg-warn-soft text-warn ring-1 ring-warn-line",
  bad: "bg-bad-soft text-bad ring-1 ring-bad-line",
  neutral: "bg-hover text-ink-soft ring-1 ring-line-strong",
};

const PILL = "inline-flex max-w-full truncate rounded-full px-2.5 py-0.5 text-xs font-medium";

function statusTone(value: string): Tone {
  const v = value.toLowerCase().trim();
  if (/^(ok|online|active|up|good|healthy|connected|yes|working|no issue)$/.test(v)) return "ok";
  if (/^(warn|warning|degraded|partial|idle|pending|-)$/.test(v)) return "warn";
  if (/^(fail|failed|error|down|offline|critical|bad|disconnected)$/.test(v)) return "bad";
  return "neutral";
}

function issueTypeTone(value: string): Tone {
  const v = value.toLowerCase().trim();
  if (v === "no issue") return "ok";
  if (/\b(critical|urgent)\b/.test(v)) return "bad";
  return "neutral";
}

function flespiStatusTone(value: string): Tone {
  return value.toLowerCase().trim() === "no issue" || statusTone(value) === "ok" ? "ok" : "bad";
}

function screenStatusTone(value: string): Tone {
  const v = value.trim();
  if (v === "-" || v === "—") return "warn";
  if (statusTone(v) === "ok") return "ok";
  return "bad";
}

function dotmatrixStatusTone(value: string): Tone {
  return statusTone(value) === "ok" ? "ok" : "bad";
}

function replacementTone(value: string): Tone | null {
  const v = value.trim().toUpperCase();
  if (v === "NEW") return "ok";
  if (v === "USED") return "warn";
  if (v === "NO" || v === "") return null;
  return "neutral";
}

export type StatusPillVariant = "status" | "issue" | "flespi" | "screen" | "dotmatrix";

export function StatusPill({
  value,
  variant = "status",
}: {
  value: string;
  variant?: StatusPillVariant;
}) {
  const tone =
    variant === "issue"
      ? issueTypeTone(value)
      : variant === "flespi"
        ? flespiStatusTone(value)
        : variant === "screen"
          ? screenStatusTone(value)
          : variant === "dotmatrix"
            ? dotmatrixStatusTone(value)
            : statusTone(value);

  if (variant === "screen" && (value.trim() === "-" || value.trim() === "—")) {
    return (
      <span className={`${PILL} ${TONE.warn} gap-1.5`} title="Screen status requires attention">
        <span
          className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-warn"
          aria-hidden
        />
        {value.trim()}
      </span>
    );
  }

  return <span className={`${PILL} ${TONE[tone]}`}>{value}</span>;
}

export function ReplacementPill({ value }: { value: string | null | undefined }) {
  const t = sanitizeText(value);
  if (t === "—") return <EmptyCell />;
  const tone = replacementTone(t);
  if (tone === null) {
    return <span className="block truncate text-ink">{t}</span>;
  }
  return <span className={`${PILL} ${TONE[tone]}`}>{t}</span>;
}

export function BoolPill({
  value,
  dangerWhenFalse = false,
}: {
  value: boolean;
  /** When true, false renders as red (e.g. disk health unhealthy). */
  dangerWhenFalse?: boolean;
}) {
  if (value) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2.5 py-0.5 text-xs font-medium text-ok ring-1 ring-ok-line">
        <span aria-hidden>✓</span> Yes
      </span>
    );
  }
  if (dangerWhenFalse) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-bad-soft px-2.5 py-0.5 text-xs font-medium text-bad ring-1 ring-bad-line">
        <span aria-hidden>✗</span> No
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-hover px-2.5 py-0.5 text-xs font-medium text-ink-soft ring-1 ring-line-strong">
      <span aria-hidden>✗</span> No
    </span>
  );
}

export function RowIndexCell({ n }: { n: number }) {
  return (
    <span className="font-mono text-xs tabular-nums text-ink-muted">
      {n}
    </span>
  );
}

const REPEAT_COUNT_TONE: Record<ReturnType<typeof repeatCountTone>, string> = {
  gray: "bg-hover text-ink-soft ring-1 ring-line-strong",
  blue: "bg-info-soft text-info ring-1 ring-info-line",
  yellow:
    "bg-warn-soft text-warn ring-1 ring-warn-line",
  red: "bg-bad-soft text-bad ring-1 ring-bad-line",
};

export function RepeatCountBadge({ count }: { count: number | null | undefined }) {
  const value = typeof count === "number" && Number.isFinite(count) ? Math.max(1, Math.trunc(count)) : 1;
  const tone = repeatCountTone(value);
  return (
    <span
      className={`inline-flex min-w-[1.75rem] items-center justify-center rounded-md px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${REPEAT_COUNT_TONE[tone]}`}
      title={`Repeat count ${value}`}
    >
      {value}
    </span>
  );
}

export function JordanReportedBadge({
  reported,
  reviewedBy,
  reportedAt,
  reportNote,
}: {
  reported: boolean | null | undefined;
  reviewedBy?: string | null;
  reportedAt?: string | null;
  reportNote?: string | null;
}) {
  if (!reported) {
    return <EmptyCell />;
  }
  const title = formatJordanTooltip({
    jordanReported: true,
    jordanReviewedBy: reviewedBy,
    jordanReportedAt: reportedAt,
    jordanReportNote: reportNote,
  });
  return (
    <span
      className="inline-flex max-w-full truncate rounded-full bg-info-soft px-2.5 py-0.5 text-xs font-medium text-info ring-1 ring-info-line"
      title={title}
      aria-label={title?.replace(/\n/g, ", ")}
    >
      Jordan Reported
    </span>
  );
}

/** IMEI cell with compact Jordan indicator; tooltip uses shared Jordan fields when reported. */
export function ImeiWithJordanIndicator({
  imei,
  jordanReported,
  jordanReviewedBy,
  jordanReportedAt,
  jordanReportNote,
}: {
  imei: string | null | undefined;
  jordanReported?: boolean | null;
  jordanReviewedBy?: string | null;
  jordanReportedAt?: string | null;
  jordanReportNote?: string | null;
}) {
  const tip = formatJordanTooltip({
    jordanReported,
    jordanReviewedBy,
    jordanReportedAt,
    jordanReportNote,
  });
  return (
    <span className="inline-flex max-w-full items-center gap-1.5" title={tip}>
      <span className="truncate font-mono text-xs font-medium text-ink">
        {sanitizeText(imei)}
      </span>
      {jordanReported ? (
        <span
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-info-soft text-[10px] font-bold leading-none text-info ring-1 ring-info-line"
          aria-label={tip?.replace(/\n/g, ", ") ?? "Jordan reported"}
        >
          J
        </span>
      ) : null}
    </span>
  );
}
