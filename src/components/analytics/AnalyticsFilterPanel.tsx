"use client";

import type { ReactNode } from "react";
import { defaultFilterState, type IssuesFilterState } from "@/lib/issue-filters";
import { IssueFilters } from "@/components/IssueFilters";
import { Alert } from "@/components/ui/alert";
import { dashboardPanel } from "@/components/issues/dashboard-ui";

type Props = {
  title: string;
  description: string;
  filters: IssuesFilterState;
  onChange: (next: IssuesFilterState) => void;
  /** Print and export controls for the page. */
  actions?: ReactNode;
  /** Controls only this page has, shown above the shared filters. */
  children?: ReactNode;
  scannedIssues: number;
  truncated: boolean;
  error: string | null;
};

/** Title, filters, limits and errors: the same top part on every analytics page. */
export function AnalyticsFilterPanel({
  title,
  description,
  filters,
  onChange,
  actions,
  children,
  scannedIssues,
  truncated,
  error,
}: Props) {
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-ink">{title}</h2>
          <p className="mt-0.5 max-w-3xl text-sm text-ink-muted">{description}</p>
        </div>
        {actions}
      </div>
      <section aria-label="Filters" className={`${dashboardPanel} analytics-no-print`}>
        {children ? <div className="px-3 pt-3 sm:px-4 sm:pt-4">{children}</div> : null}
        <IssueFilters value={filters} onChange={onChange} resetState={defaultFilterState()} />
      </section>
      {truncated ? (
        <Alert tone="warn">
          These numbers cover the newest {scannedIssues.toLocaleString()} matching issues only. Narrow the filters for a
          complete count.
        </Alert>
      ) : null}
      {error ? <Alert title="The numbers could not be loaded">{error}</Alert> : null}
    </>
  );
}
