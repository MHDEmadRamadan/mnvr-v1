"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useModalFocus } from "@/hooks/useModalFocus";

type SheetProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  /** Optional compact control rendered beside the title (e.g. status badge). */
  titleAccessory?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Wider panel for detail views (e.g. issue drawer). */
  wide?: boolean;
};

export function Sheet({
  open,
  onClose,
  title,
  description,
  titleAccessory,
  children,
  footer,
  wide,
}: SheetProps) {
  const ref = useModalFocus<HTMLElement>(open, onClose);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 m-0 flex justify-end">
      <button
        type="button"
        aria-label="Close panel"
        tabIndex={-1}
        className="absolute inset-0 bg-scrim"
        onClick={onClose}
      />
      <section
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sheet-title"
        className={[
          "relative flex h-full w-full flex-col border-l border-line bg-surface shadow-xl outline-none",
          wide ? "max-w-2xl" : "max-w-lg sm:max-w-xl",
        ].join(" ")}
      >
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-4 py-4 sm:px-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="sheet-title" className="text-lg font-semibold text-ink">
                {title}
              </h2>
              {titleAccessory}
            </div>
            {description ? (
              <p className="mt-1 text-sm text-ink-muted">{description}</p>
            ) : null}
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </Button>
        </header>
        <div tabIndex={0} className="min-h-0 flex-1 overflow-y-auto px-4 py-4 outline-none sm:px-6">{children}</div>
        {footer ? (
          <footer className="shrink-0 border-t border-line px-4 py-3 sm:px-6">{footer}</footer>
        ) : null}
      </section>
    </div>
  );
}
