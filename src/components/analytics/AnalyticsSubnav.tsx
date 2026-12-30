"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ANALYTICS_NAV } from "@/types/analytics";

export function AnalyticsSubnav() {
  const pathname = usePathname() || "";

  return (
    <nav aria-label="Analytics" className="flex gap-1 overflow-x-auto border-b border-line">
      {ANALYTICS_NAV.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={[
              "whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium",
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
