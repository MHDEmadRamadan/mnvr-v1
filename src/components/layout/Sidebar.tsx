"use client";

import { useCallback, useSyncExternalStore } from "react";
import { Icon } from "@/components/ui/icon";
import { BrandMark, BrandName } from "@/components/layout/Brand";
import { NavLinks } from "@/components/layout/NavLinks";

const KEY = "mnvr-sidebar-collapsed";
const EVENT = "mnvr-sidebar-change";

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

/** Side menu from tablet size up. On a phone the header opens the same links in a panel. */
export function Sidebar() {
  const collapsed = useSyncExternalStore(subscribe, read, () => false);
  const toggle = useCallback(() => {
    try {
      localStorage.setItem(KEY, read() ? "0" : "1");
    } catch {
      // private mode: the menu simply opens again on the next page
    }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  const label = collapsed ? "Expand sidebar" : "Collapse sidebar";

  return (
    <aside
      className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-line bg-surface md:flex ${collapsed ? "w-16" : "w-56"}`}
    >
      <div className={`flex h-14 items-center gap-2.5 border-b border-line ${collapsed ? "justify-center" : "px-4"}`}>
        <BrandMark />
        {collapsed ? null : <BrandName />}
      </div>
      <NavLinks compact={collapsed} />
      <div className="border-t border-line p-2">
        <button
          type="button"
          onClick={toggle}
          aria-label={label}
          title={label}
          className={`flex h-9 w-full items-center gap-3 rounded-md text-sm text-ink-muted hover:bg-hover hover:text-ink ${collapsed ? "justify-center" : "px-3"}`}
        >
          <Icon name={collapsed ? "right" : "left"} />
          {collapsed ? null : "Collapse"}
        </button>
      </div>
    </aside>
  );
}
