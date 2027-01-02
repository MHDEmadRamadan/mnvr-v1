"use client";

import { useId, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useModalFocus } from "@/hooks/useModalFocus";

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  /** "form" fills a phone screen and scrolls inside; "small" is for questions. */
  size?: "small" | "form";
};

export function Dialog({ open, onClose, title, description, children, footer, size = "small" }: DialogProps) {
  const id = useId();
  const ref = useModalFocus<HTMLDivElement>(open, onClose);
  if (!open) return null;
  const form = size === "form";

  return (
    <div className={`fixed inset-0 z-50 m-0 flex justify-center ${form ? "sm:p-6" : "items-center p-4"}`}>
      <div className="absolute inset-0 bg-scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={description ? `${id}-text` : undefined}
        className={[
          "relative flex w-full flex-col bg-surface shadow-xl outline-none",
          form
            ? "h-full max-w-4xl sm:h-auto sm:max-h-full sm:self-start sm:rounded-xl sm:border sm:border-line"
            : "max-h-full max-w-md rounded-xl border border-line",
        ].join(" ")}
      >
        <header className="flex shrink-0 items-start justify-between gap-4 px-4 pt-4 sm:px-5">
          <div className="min-w-0">
            <h2 id={`${id}-title`} className="text-lg font-semibold text-ink">
              {title}
            </h2>
            {description ? (
              <div id={`${id}-text`} className="mt-1 break-words text-sm text-ink-soft">
                {description}
              </div>
            ) : null}
          </div>
          {form ? (
            <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
              <Icon name="close" />
            </Button>
          ) : null}
        </header>
        {children ? <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">{children}</div> : null}
        {footer ? (
          <footer className={`shrink-0 px-4 py-3 sm:px-5 ${form ? "border-t border-line" : "pb-4"}`}>{footer}</footer>
        ) : null}
      </div>
    </div>
  );
}
