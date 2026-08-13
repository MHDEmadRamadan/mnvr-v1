/** Recycle Bin retention: soft-deleted issues are kept this many days after `deleted_at`. */
export const RECYCLE_BIN_RETENTION_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;
export const RECYCLE_BIN_RETENTION_MS = RECYCLE_BIN_RETENTION_DAYS * DAY_MS;

function parseDeletedAt(deletedAt: string | null | undefined): number | null {
  if (!deletedAt) return null;
  const t = new Date(deletedAt).getTime();
  return Number.isFinite(t) ? t : null;
}

/** Eligible for automatic permanent delete: `deleted_at IS NOT NULL AND deleted_at <= now() - 30 days`. */
export function isExpiredRecycleBinIssue(
  deletedAt: string | null | undefined,
  now: Date,
): boolean {
  const t = parseDeletedAt(deletedAt);
  if (t == null) return false;
  return t <= now.getTime() - RECYCLE_BIN_RETENTION_MS;
}

/** Active (never soft-deleted) rows are never eligible for retention cleanup. */
export function isEligibleForRecycleBinCleanup(
  deletedAt: string | null | undefined,
  now: Date,
): boolean {
  return isExpiredRecycleBinIssue(deletedAt, now);
}

/** Restore is allowed only while the issue is still inside the 30-day window. */
export function isRecycleBinRestoreEligible(
  deletedAt: string | null | undefined,
  now: Date,
): boolean {
  const t = parseDeletedAt(deletedAt);
  if (t == null) return false;
  return t > now.getTime() - RECYCLE_BIN_RETENTION_MS;
}

export function recycleBinExpiresAt(deletedAt: string): Date {
  return new Date(new Date(deletedAt).getTime() + RECYCLE_BIN_RETENTION_MS);
}

/** Whole days remaining until expiry (ceil). Negative when already expired. */
export function recycleBinDaysRemaining(deletedAt: string, now: Date): number {
  return Math.ceil((recycleBinExpiresAt(deletedAt).getTime() - now.getTime()) / DAY_MS);
}

export function describeRecycleBinDaysRemaining(daysRemaining: number): string {
  if (daysRemaining < 0) return "Expired";
  if (daysRemaining === 0) return "Expires today";
  if (daysRemaining === 1) return "1 day remaining";
  return `${daysRemaining} days remaining`;
}

export function selectIssuesEligibleForCleanup<T extends { deletedAt?: string | null }>(
  issues: T[],
  now: Date,
): T[] {
  return issues.filter((issue) => isEligibleForRecycleBinCleanup(issue.deletedAt, now));
}
