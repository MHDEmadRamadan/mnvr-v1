"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { ANALYTICS_NAV } from "@/types/analytics";

export function AnalyticsSubnav() {
  const pathname = usePathname() || "";

  const nav = useRef<HTMLElement>(null);

  // On a phone the tabs are wider than the screen: bring the open one into view.
  useEffect(() => {
    const el = nav.current;
    const tab = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (el && tab) el.scrollLeft = tab.offsetLeft - (el.clientWidth - tab.offsetWidth) / 2;
  }, [pathname]);

  return (
    <nav ref={nav} aria-label="Analytics" className="relative flex sm:gap-1 overflow-x-auto border-b border-line">
      {ANALYTICS_NAV.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={[
              "whitespace-nowrap border-b-2 px-2.5 py-2 text-sm sm:px-3 font-medium",
              active
                ? "border-accent text-accent"
                : "border-transparent text-ink-soft hover:border-line-strong hover:text-ink",
            ].join(" ")}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
