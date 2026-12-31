"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useModalFocus } from "@/hooks/useModalFocus";
import { BrandMark, BrandName } from "@/components/layout/Brand";
import { NavLinks } from "@/components/layout/NavLinks";

export function PhoneMenu() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const ref = useModalFocus<HTMLDivElement>(open, close);

  // Turned to landscape, the side menu takes over: close this one, or it would keep the page from scrolling unseen.
  useEffect(() => {
    if (!open) return;
    const wide = window.matchMedia("(min-width: 768px)");
    const onChange = () => { if (wide.matches) setOpen(false); };
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, [open]);

  return (
    <div className="md:hidden">
      <Button variant="ghost" size="icon" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}>
        <Icon name="menu" />
      </Button>
      {open ? (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-scrim" onClick={close} aria-hidden="true" />
          <div
            ref={ref}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            className="relative flex h-full w-72 max-w-[85vw] flex-col bg-surface shadow-xl outline-none"
          >
            <div className="flex h-14 items-center gap-2.5 border-b border-line pl-4 pr-2">
              <BrandMark />
              <BrandName />
              <Button variant="ghost" size="icon" className="ml-auto" aria-label="Close menu" onClick={close}>
                <Icon name="close" />
              </Button>
            </div>
            <NavLinks onChoose={close} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
