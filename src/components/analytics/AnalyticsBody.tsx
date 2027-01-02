import type { ReactNode } from "react";
import { dashboardPanel } from "@/components/issues/dashboard-ui";

type Props = {
  /** True once numbers from the server are on screen. */
  ready: boolean;
  /** The first load failed. The filter panel above already says so and offers a retry. */
  failed: boolean;
  children: ReactNode;
};

/** Holds back the numbers until they are real, so a page that is loading or failed never shows zeros. */
export function AnalyticsBody({ ready, failed, children }: Props) {
  if (ready) return <>{children}</>;
  if (failed) return null;
  return (
    <div role="status" aria-label="Loading numbers" className="space-y-6">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <div key={n} className={`${dashboardPanel} space-y-3 p-4`}>
            <div className="h-3 w-24 max-w-full animate-pulse rounded bg-hover" />
            <div className="h-7 w-16 animate-pulse rounded bg-hover" />
          </div>
        ))}
      </div>
      <div className={`${dashboardPanel} space-y-3 p-4`}>
        {[0, 1, 2, 3].map((n) => (
          <div key={n} className="h-8 animate-pulse rounded bg-hover" />
        ))}
      </div>
    </div>
  );
}
