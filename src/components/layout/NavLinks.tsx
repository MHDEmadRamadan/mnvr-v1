"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { Icon } from "@/components/ui/icon";
import { isActive, navFor } from "@/components/layout/nav";

export function NavLinks({ compact = false, onChoose }: { compact?: boolean; onChoose?: () => void }) {
  const pathname = usePathname() || "/";
  const { isAdmin } = useAuth();

  return (
    <nav aria-label="Main" className="flex-1 overflow-y-auto px-2 py-3">
      {navFor(isAdmin).map((group) => (
        <div key={group.title} className="mb-4">
          {compact ? null : <p className="px-3 pb-1 text-xs font-medium text-ink-faint">{group.title}</p>}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = isActive(pathname, item);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onChoose}
                    aria-label={item.label}
                    aria-current={active ? "page" : undefined}
                    title={compact ? item.label : undefined}
                    className={[
                      "flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors md:h-9",
                      compact ? "justify-center px-0" : "",
                      active ? "bg-accent-soft text-accent" : "text-ink-soft hover:bg-hover hover:text-ink",
                    ].join(" ")}
                  >
                    <Icon name={item.icon} />
                    {compact ? null : <span className="truncate">{item.label}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
