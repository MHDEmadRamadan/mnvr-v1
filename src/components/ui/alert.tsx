import type { ReactNode } from "react";

const tones = {
  bad: "border-bad-line bg-bad-soft text-bad",
  warn: "border-warn-line bg-warn-soft text-warn",
  ok: "border-ok-line bg-ok-soft text-ok",
  info: "border-info-line bg-info-soft text-info",
} as const;

type AlertProps = { tone?: keyof typeof tones; title?: string; children?: ReactNode; action?: ReactNode; className?: string };

/** Inline message. Problems interrupt a screen reader, everything else waits its turn. */
export function Alert({ tone = "bad", title, children, action, className = "" }: AlertProps) {
  return (
    <div
      role={tone === "bad" ? "alert" : "status"}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${tones[tone]} ${className}`}
    >
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div>{children}</div> : null}
      </div>
      {action}
    </div>
  );
}
