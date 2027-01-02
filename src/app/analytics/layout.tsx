import type { ReactNode } from "react";
import { PageHeader } from "@/components/ui/page-header";
import { AnalyticsSubnav } from "@/components/analytics/AnalyticsSubnav";

export default function AnalyticsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-4">
      <div className="analytics-no-print">
        <PageHeader title="Analytics" />
      </div>
      <div className="analytics-no-print">
        <AnalyticsSubnav />
      </div>
      {children}
    </div>
  );
}
