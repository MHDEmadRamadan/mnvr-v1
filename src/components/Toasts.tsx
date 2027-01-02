"use client";

import { Icon } from "@/components/ui/icon";

export type Toast = {
  id: string;
  type: "success" | "error";
  message: string;
};

/** Short results of an action, read out by screen readers. At the top, so they never cover Save or Cancel. Errors stay longer, and all can be closed. */
export function Toasts({ toasts, onDismiss }: { toasts: Toast[]; onDismiss?: (id: string) => void }) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 top-3 z-[60] mx-auto flex max-w-md flex-col gap-2"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.type === "error" ? "alert" : undefined}
          className={[
            "pointer-events-auto flex w-full items-start gap-2.5 rounded-lg border p-3 text-sm shadow-lg",
            t.type === "success" ? "border-ok-line bg-ok-soft text-ok" : "border-bad-line bg-bad-soft text-bad",
          ].join(" ")}
        >
          <Icon name={t.type === "success" ? "check" : "alert"} className="mt-0.5 h-4 w-4" />
          <span className="min-w-0 flex-1 break-words">{t.message}</span>
          {onDismiss ? (
            <button type="button" aria-label="Dismiss message" onClick={() => onDismiss(t.id)} className="rounded p-0.5">
              <Icon name="close" className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}
