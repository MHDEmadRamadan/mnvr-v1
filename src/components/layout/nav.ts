import type { IconName } from "@/components/ui/icon";
import { isVisitsV2Enabled } from "@/lib/visits/visit-model";

export type NavItem = { href: string; label: string; icon: IconName; adminOnly?: boolean; exact?: boolean; section?: string };

const NAV: { title: string; items: NavItem[] }[] = [
  {
    title: "Maintenance",
    items: [
      { href: "/issues", label: "Issues", icon: "issues", exact: true },
      ...(isVisitsV2Enabled() ? [{ href: "/visits", label: "Earlier visits", icon: "visits" as const }] : []),
      { href: "/analytics/command-center", label: "Analytics", icon: "chart", adminOnly: true, section: "/analytics" },
    ],
  },
  {
    title: "Administration",
    items: [
      { href: "/admin/users", label: "Users", icon: "users", adminOnly: true },
      { href: "/issues/recycle-bin", label: "Recycle Bin", icon: "bin", adminOnly: true },
    ],
  },
  { title: "Account", items: [{ href: "/profile", label: "Profile", icon: "user" }] },
];

export function navFor(isAdmin: boolean) {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i.adminOnly || isAdmin) })).filter((g) => g.items.length);
}

export function isActive(pathname: string, item: NavItem): boolean {
  const root = item.section ?? item.href;
  return pathname === root || (!item.exact && pathname.startsWith(`${root}/`));
}
