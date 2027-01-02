"use client";

import type { IssueKpis } from "@/types/issue";
import { dashboardPanel } from "@/components/issues/dashboard-ui";

/** `unknown`: the numbers could not be loaded, so a dash shows instead of a false 0. */
type IssueKpiCardsProps = { kpis: IssueKpis; loading: boolean; filtered: boolean; unknown?: boolean };

export function IssueKpiCards({ kpis, loading, filtered, unknown }: IssueKpiCardsProps) {
  const cards = [
    { key: "total" as const, label: filtered ? "Matching issues" : "All issues", hint: filtered ? "Records that match the filters" : "Every active record" },
    { key: "issuesThisMonth" as const, label: "This month", hint: "Of these, created this calendar month" },
    { key: "uniqueIssues" as const, label: "Different faults", hint: "Of these, distinct fault descriptions" },
  ];
  return (
    <dl className={`${dashboardPanel} grid grid-cols-3 divide-x divide-line`}>
      {cards.map((card) => (
        <div key={card.key} className="px-3 py-3 sm:px-5" title={card.hint}>
          <dt className="text-xs text-ink-muted sm:text-sm">{card.label}</dt>
          <dd className="mt-0.5 text-xl font-semibold tabular-nums text-ink sm:text-2xl">
            {loading ? (
              <span className="inline-block h-6 w-12 animate-pulse rounded bg-line align-middle" />
            ) : (
              unknown ? "—" : kpis[card.key].toLocaleString()
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
