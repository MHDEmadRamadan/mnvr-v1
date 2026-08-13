import type { ReactNode } from "react";
import { AnalyticsSubnav } from "@/components/analytics/AnalyticsSubnav";

export default function AnalyticsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-6">
      <header className="analytics-no-print">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Analytics
        </h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Investigate maintenance issues — every number opens the underlying records.
        </p>
      </header>
      <div className="analytics-no-print">
        <AnalyticsSubnav />
      </div>
      {children}
    </div>
  );
}
