import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  RECYCLE_BIN_RETENTION_DAYS,
  describeRecycleBinDaysRemaining,
  isEligibleForRecycleBinCleanup,
  isExpiredRecycleBinIssue,
  isRecycleBinRestoreEligible,
  recycleBinDaysRemaining,
  recycleBinExpiresAt,
  selectIssuesEligibleForCleanup,
} from "./recycle-bin-retention";

const NOW = new Date("2026-08-13T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

function daysAgo(days: number, now = NOW): string {
  return new Date(now.getTime() - days * DAY_MS).toISOString();
}

describe("recycle bin 30-day retention", () => {
  it("uses a 30-day retention window", () => {
    assert.equal(RECYCLE_BIN_RETENTION_DAYS, 30);
  });

  it("does not permanently delete a newly soft-deleted issue", () => {
    assert.equal(isEligibleForRecycleBinCleanup(NOW.toISOString(), NOW), false);
    assert.equal(isRecycleBinRestoreEligible(NOW.toISOString(), NOW), true);
  });

  it("does not permanently delete an issue deleted 29 days ago", () => {
    const deletedAt = daysAgo(29);
    assert.equal(isEligibleForRecycleBinCleanup(deletedAt, NOW), false);
    assert.equal(isRecycleBinRestoreEligible(deletedAt, NOW), true);
  });

  it("treats an issue deleted exactly 30 days ago as eligible for cleanup", () => {
    const deletedAt = daysAgo(30);
    assert.equal(isExpiredRecycleBinIssue(deletedAt, NOW), true);
    assert.equal(isEligibleForRecycleBinCleanup(deletedAt, NOW), true);
    assert.equal(isRecycleBinRestoreEligible(deletedAt, NOW), false);
  });

  it("treats an issue deleted just beyond 30 days as eligible for cleanup", () => {
    const deletedAt = daysAgo(30, new Date(NOW.getTime() - 1));
    assert.equal(isEligibleForRecycleBinCleanup(deletedAt, NOW), true);
    assert.equal(isRecycleBinRestoreEligible(deletedAt, NOW), false);
  });

  it("never selects an active issue with deleted_at null for cleanup", () => {
    assert.equal(isEligibleForRecycleBinCleanup(null, NOW), false);
    assert.equal(isEligibleForRecycleBinCleanup(undefined, NOW), false);
    assert.equal(isRecycleBinRestoreEligible(null, NOW), false);
  });

  it("is idempotent: a second cleanup pass finds nothing new among remaining rows", () => {
    const issues = [
      { id: "active", deletedAt: null },
      { id: "fresh", deletedAt: daysAgo(1) },
      { id: "expired", deletedAt: daysAgo(31) },
    ];
    const first = selectIssuesEligibleForCleanup(issues, NOW);
    assert.deepEqual(
      first.map((i) => i.id),
      ["expired"],
    );
    const remaining = issues.filter((i) => !first.some((d) => d.id === i.id));
    const second = selectIssuesEligibleForCleanup(remaining, NOW);
    assert.deepEqual(second, []);
  });

  it("restore remains eligible inside the 30-day window", () => {
    const deletedAt = daysAgo(10);
    assert.equal(isRecycleBinRestoreEligible(deletedAt, NOW), true);
    assert.equal(isEligibleForRecycleBinCleanup(deletedAt, NOW), false);
  });

  it("a restored issue (deleted_at cleared) is not in the recycle bin set", () => {
    const before = [{ id: "1", deletedAt: daysAgo(5) }];
    assert.equal(selectIssuesEligibleForCleanup(before, NOW).length, 0);
    assert.equal(isRecycleBinRestoreEligible(before[0]!.deletedAt, NOW), true);

    const afterRestore = [{ id: "1", deletedAt: null }];
    assert.equal(isRecycleBinRestoreEligible(afterRestore[0]!.deletedAt, NOW), false);
    assert.equal(selectIssuesEligibleForCleanup(afterRestore, NOW).length, 0);
  });

  it("cleanup does not affect unrelated active issues in a mixed set", () => {
    const issues = [
      { id: "a", deletedAt: null },
      { id: "b", deletedAt: daysAgo(2) },
      { id: "c", deletedAt: daysAgo(40) },
      { id: "d", deletedAt: null },
    ];
    const removed = selectIssuesEligibleForCleanup(issues, NOW);
    assert.deepEqual(
      removed.map((i) => i.id),
      ["c"],
    );
    const kept = issues.filter((i) => !removed.some((r) => r.id === i.id));
    assert.deepEqual(
      kept.map((i) => i.id),
      ["a", "b", "d"],
    );
  });

  it("computes expiration as deleted_at plus 30 days", () => {
    const deletedAt = "2026-08-10T15:00:00.000Z";
    const expires = recycleBinExpiresAt(deletedAt);
    assert.equal(expires.toISOString(), "2026-09-09T15:00:00.000Z");
    assert.equal(recycleBinDaysRemaining(deletedAt, new Date("2026-09-02T15:00:00.000Z")), 7);
    assert.equal(describeRecycleBinDaysRemaining(7), "7 days remaining");
    assert.equal(describeRecycleBinDaysRemaining(1), "1 day remaining");
    assert.equal(describeRecycleBinDaysRemaining(0), "Expires today");
    assert.equal(describeRecycleBinDaysRemaining(-1), "Expired");
  });
});

describe("recycle bin retention permissions and query scope", () => {
  const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

  it("keeps Recycle Bin admin-only in AuthGate and the menu", async () => {
    const authGate = readFileSync(join(repoRoot, "src", "components", "auth", "AuthGate.tsx"), "utf8");
    const { navFor } = await import("@/components/layout/nav");
    assert.match(authGate, /pathname\.startsWith\("\/issues\/recycle-bin"\)/);
    const links = (admin: boolean) => navFor(admin).flatMap((g) => g.items.map((i) => i.href));
    assert.deepEqual(links(false), ["/issues", "/profile"]);
    assert.ok(links(true).includes("/issues/recycle-bin"));
  });

  it("keeps Analytics on the active-issues filter path", () => {
    const analytics = readFileSync(
      join(repoRoot, "src", "lib", "analytics", "analytics-service.ts"),
      "utf8",
    );
    assert.match(analytics, /recycleBinOnly:\s*false/);
    assert.doesNotMatch(analytics, /recycleBinOnly:\s*true/);
  });

  it("schedules database cleanup on deleted_at and does not expose it to authenticated roles", () => {
    const sql = readFileSync(
      join(repoRoot, "supabase", "migrations", "20260813180710_recycle_bin_30_day_retention.sql"),
      "utf8",
    );
    assert.match(sql, /deleted_at is not null/);
    assert.match(sql, /deleted_at <= now\(\) - interval '30 days'/);
    assert.match(sql, /cron\.schedule\(/);
    assert.match(sql, /cleanup-expired-recycle-bin-issues/);
    assert.match(sql, /revoke execute on function public\.cleanup_expired_recycle_bin_issues\(\) from public, anon, authenticated/);
    assert.match(sql, /revoke execute on function public\.purge_recycle_bin_issues\(uuid\[\]\) from public, anon, authenticated/);
  });
});
