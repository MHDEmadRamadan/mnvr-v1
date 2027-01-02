import type { Issue, IssueQueryFilters } from "@/types/issue";

/** Reliability badge for Analytics UI. */
export type AnalyticsTrust = "trusted" | "caveat" | "directional";

/** Issue text fields used as failure-category lenses. */
export type FailureCategoryField =
  | "pmmIssue"
  | "motherboardIssue"
  | "ssdIssue"
  | "otherIssue";

export type AnalyticsDrillView = "issues" | "pairs";

/**
 * Drill context passed from KPI/chart → Result Workspace.
 * Maps onto IssueQueryFilters (+ optional post-filters the RPC cannot express yet).
 */
export type AnalyticsDrill = {
  title: string;
  breadcrumb: string[];
  /** Shared Issues filter engine payload (soft-delete excluded by default). */
  filters: IssueQueryFilters;
  /** Require non-empty trimmed text on this issue field (post-RPC filter). */
  requireNonEmpty?: FailureCategoryField;
  /**
   * Post-RPC: keep issues with any active replacement on the latest snapshot.
   * Caveated — not issue-time replacement history.
   */
  requireAnyReplacement?: boolean;
  /**
   * Post-RPC: Jordan-reported issues with a non-empty jordan_report_note.
   * Note presence is not filterable via page_filtered_issues RPC today.
   */
  requireJordanHasNote?: boolean;
  /**
   * Post-RPC: Jordan-reported issues with a non-empty jordan_reviewed_by
   * (named handler — not a formal review workflow).
   */
  requireJordanNamedHandler?: boolean;
  /**
   * Post-RPC: keep issues with empty/missing vehicle number.
   * Used when ranking buckets use the "(no vehicle)" placeholder (RPC cannot match blank).
   */
  requireEmptyVehicle?: boolean;
  /**
   * Post-RPC: keep issues with empty/missing device IMEI.
   * Used when ranking buckets use the "(no IMEI)" placeholder.
   */
  requireEmptyImei?: boolean;
  /**
   * Post-RPC: keep issues whose shared pair `repeat_count` is in [min, max] (inclusive).
   * Used for chronic / intensity band issue lists.
   */
  repeatCountMin?: number;
  repeatCountMax?: number;
  /** Result grain. */
  view?: AnalyticsDrillView;
  /** When view=pairs, minimum shared repeat_count for the pair. */
  pairMinRepeat?: number;
  /** When view=pairs, maximum shared repeat_count for the pair (inclusive). */
  pairMaxRepeat?: number;
  /**
   * When view=pairs, filter by issueCountInScope band instead of repeat_count.
   * Intensity within the current Analytics filter scope.
   */
  pairScopeCountMin?: number;
  pairScopeCountMax?: number;
  /** When view=pairs, keep only pairs with jordanCount > 0 in the scoped set. */
  pairRequireJordan?: boolean;
  /**
   * Post-RPC: SSD or Motherboard replacement snapshot is NEW,
   * or (for PMM lens) pmmReplaced — matches Investigation NEW counts.
   */
  requireReplacementNew?: boolean;
  /**
   * Post-RPC: SSD or Motherboard replacement snapshot is USED.
   * PMM has no USED state — returns empty when only that applies.
   */
  requireReplacementUsed?: boolean;
  /**
   * Post-RPC: keep issues whose created_by UUID matches (employee ownership).
   * RPC createdBy is ILIKE on profile name/email — this enforces exact identity.
   */
  requireCreatedById?: string;
  /** Post-RPC: keep issues with missing created_by. */
  requireEmptyCreatedBy?: boolean;
  /**
   * Post-RPC: keep issues whose trimmed text on this field equals requireExactValue.
   * Used so Pareto phrase drills match exact-phrase counts, not ILIKE contains.
   */
  requireExactField?: FailureCategoryField;
  requireExactValue?: string;
  trust?: AnalyticsTrust;
  trustNote?: string;
};

export type AnalyticsKpiCard = {
  id: string;
  label: string;
  value: number;
  /** True when there is nothing to compute from; the card then shows a dash, not 0. */
  empty?: boolean;
  /** Display as percent (0–100 already scaled) or integer count. */
  format: "count" | "percent";
  trust: AnalyticsTrust;
  trustNote?: string;
  subtitle?: string;
  drill: AnalyticsDrill;
};

export type FailureCategoryBreakdown = {
  field: FailureCategoryField;
  label: string;
  count: number;
  drill: AnalyticsDrill;
};

export type AnalyticsPairRow = {
  key: string;
  vehicleNumber: string;
  deviceImei: string;
  repeatCount: number;
  issueCountInScope: number;
  jordanCount: number;
  firstCreatedAt: string | null;
  lastCreatedAt: string | null;
};

export type CommandCenterMetrics = {
  generatedAt: string;
  /** Issues scanned for aggregation (capped like Issues export). */
  scannedIssues: number;
  truncated: boolean;
  baseFilters: IssueQueryFilters;
  kpis: AnalyticsKpiCard[];
  failureCategories: FailureCategoryBreakdown[];
  topFailureLabel: string | null;
  topFailureCount: number;
};

export type AnalyticsQueryResult =
  | {
      view: "issues";
      title: string;
      breadcrumb: string[];
      trust?: AnalyticsTrust;
      trustNote?: string;
      items: Issue[];
      total: number;
      page: number;
      pageSize: number;
      totalPages: number;
      truncated: boolean;
    }
  | {
      view: "pairs";
      title: string;
      breadcrumb: string[];
      trust?: AnalyticsTrust;
      trustNote?: string;
      items: AnalyticsPairRow[];
      total: number;
      page: number;
      pageSize: number;
      totalPages: number;
      truncated: boolean;
    };

export const ANALYTICS_NAV = [
  { href: "/analytics/command-center", label: "Overview" },
  { href: "/analytics/investigation", label: "Investigation" },
  { href: "/analytics/reliability", label: "Reliability" },
  { href: "/analytics/jordan", label: "Jordan" },
  { href: "/analytics/employees", label: "Employees" },
] as const;
