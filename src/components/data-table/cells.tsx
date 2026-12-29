"use client";

import type { ReactNode } from "react";
import { formatJordanTooltip } from "@/lib/issues/jordan-tooltip";
import { repeatCountTone } from "@/lib/issues/repeat-count";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function EmptyCell() {
  return (
    <span className="inline-flex min-w-[1.25rem] items-center justify-center rounded-md bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-400 dark:bg-zinc-800/80 dark:text-zinc-500">
      —
    </span>
  );
}

export function NotRecorded() {
  return (
    <span className="inline-flex items-center rounded-md border border-dashed border-zinc-300 px-1.5 py-0.5 text-xs font-normal text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
      Not recorded
    </span>
  );
}

export function VisitUnknown() {
  return (
    <span
      title="Older visits shared one set of readings. Open the record to see the stored values."
      className="inline-flex items-center rounded-md bg-amber-500/10 px-1.5 py-0.5 text-xs font-normal text-amber-800 ring-1 ring-amber-500/20 dark:text-amber-300"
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
    hour: "2-digit",
    minute: "2-digit",
  });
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
  ok: "bg-emerald-500/10 text-emerald-700 ring-1 ring-emerald-500/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/30",
  warn: "bg-amber-500/10 text-amber-800 ring-1 ring-amber-500/20 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30",
  bad: "bg-red-500/10 text-red-700 ring-1 ring-red-500/20 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-500/30",
  neutral: "bg-zinc-500/10 text-zinc-700 ring-1 ring-zinc-500/15 dark:bg-zinc-500/15 dark:text-zinc-300 dark:ring-zinc-500/25",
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
  return value.toLowerCase().trim() === "no issue" ? "ok" : "bad";
}

function screenStatusTone(value: string): Tone {
  const v = value.trim();
  if (v === "-" || v === "—") return "warn";
  if (v.toLowerCase() === "working") return "ok";
  return "bad";
}

function dotmatrixStatusTone(value: string): Tone {
  return value.toLowerCase().trim() === "working" ? "ok" : "bad";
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
          className="inline-block h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-amber-500 dark:bg-amber-400"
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
    return <span className="block truncate text-zinc-800 dark:text-zinc-200">{t}</span>;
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
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-500/20 dark:text-emerald-300">
        <span aria-hidden>✓</span> Yes
      </span>
    );
  }
  if (dangerWhenFalse) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-500/10 px-2.5 py-0.5 text-xs font-medium text-red-700 ring-1 ring-red-500/20 dark:text-red-300">
        <span aria-hidden>✗</span> No
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-zinc-500/10 px-2.5 py-0.5 text-xs font-medium text-zinc-600 ring-1 ring-zinc-500/15 dark:text-zinc-400">
      <span aria-hidden>✗</span> No
    </span>
  );
}

export function RowIndexCell({ n }: { n: number }) {
  return (
    <span className="inline-flex h-7 min-w-[1.75rem] items-center justify-center rounded-md bg-zinc-100 font-mono text-xs font-semibold tabular-nums text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
      {n}
    </span>
  );
}

const REPEAT_COUNT_TONE: Record<ReturnType<typeof repeatCountTone>, string> = {
  gray: "bg-zinc-500/10 text-zinc-700 ring-1 ring-zinc-500/20 dark:bg-zinc-500/15 dark:text-zinc-300 dark:ring-zinc-500/30",
  blue: "bg-sky-500/10 text-sky-800 ring-1 ring-sky-500/25 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/35",
  yellow:
    "bg-amber-500/10 text-amber-900 ring-1 ring-amber-500/25 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/35",
  red: "bg-red-500/10 text-red-700 ring-1 ring-red-500/25 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-500/35",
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
      className="inline-flex max-w-full truncate rounded-full bg-sky-500/10 px-2.5 py-0.5 text-xs font-medium text-sky-800 ring-1 ring-sky-500/20 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/30"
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
      <span className="truncate font-mono text-xs font-medium text-zinc-800 dark:text-zinc-200">
        {sanitizeText(imei)}
      </span>
      {jordanReported ? (
        <span
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-sky-500/15 text-[10px] leading-none ring-1 ring-sky-500/30"
          aria-label={tip?.replace(/\n/g, ", ") ?? "Jordan reported"}
        >
          🇯🇴
        </span>
      ) : null}
    </span>
  );
}
