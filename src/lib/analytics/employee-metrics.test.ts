import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Issue } from "@/types/issue";
import { filterIssuesForDrill } from "@/lib/analytics/analytics-core";
import {
  UNASSIGNED_EMPLOYEE_ID,
  computeEmployeeMetrics,
  monthOverMonthChange,
} from "@/lib/analytics/employee-metrics";

function issue(partial: Partial<Issue> & Pick<Issue, "id">): Issue {
  return {
    deviceId: "d1",
    issueType: "General",
    motherboardIssue: "",
    pmmIssue: "",
    ssdIssue: "",
    otherIssue: "",
    description: "",
    createdAt: "2026-08-01T12:00:00.000Z",
    repeatCount: 1,
    imeiChanged: null,
    simChanged: null,
    deviceChanged: false,
    pmmReplaced: false,
    jordanReported: false,
    vehicleNumber: "V1",
    deviceImei: "111",
    ssd: "No",
    motherboard: "No",
    sataCable: "No",
    ...partial,
  };
}

const NOW = new Date("2026-08-13T12:00:00.000Z");

describe("monthOverMonthChange", () => {
  it("computes (this - prev) / prev * 100", () => {
    assert.equal(monthOverMonthChange(12, 10), 20);
    assert.equal(monthOverMonthChange(5, 10), -50);
  });

  it("returns null when previous month is 0", () => {
    assert.equal(monthOverMonthChange(8, 0), null);
    assert.equal(monthOverMonthChange(0, 0), null);
  });
});

describe("employee-metrics", () => {
  it("counts all-time issues per created_by", () => {
    const issues = [
      issue({ id: "1", createdById: "u1", createdByName: "Ahmed" }),
      issue({ id: "2", createdById: "u1", createdByName: "Ahmed" }),
      issue({ id: "3", createdById: "u2", createdByName: "Sara" }),
    ];
    const metrics = computeEmployeeMetrics(issues, {}, false, NOW);
    assert.equal(metrics.summary.totalIssues, 3);
    assert.equal(metrics.ranking[0]?.name, "Ahmed");
    assert.equal(metrics.ranking[0]?.allTime, 2);
    assert.equal(metrics.ranking[1]?.name, "Sara");
    assert.equal(metrics.ranking[1]?.allTime, 1);
  });

  it("counts current-month issues using created_at", () => {
    const issues = [
      issue({
        id: "1",
        createdById: "u1",
        createdByName: "Ahmed",
        createdAt: "2026-08-05T00:00:00.000Z",
      }),
      issue({
        id: "2",
        createdById: "u1",
        createdByName: "Ahmed",
        createdAt: "2026-07-20T00:00:00.000Z",
      }),
    ];
    const metrics = computeEmployeeMetrics(issues, {}, false, NOW);
    assert.equal(metrics.summary.thisMonth, 1);
    assert.equal(metrics.ranking[0]?.thisMonth, 1);
    assert.equal(metrics.ranking[0]?.allTime, 2);
  });

  it("counts previous-month issues using created_at", () => {
    const issues = [
      issue({
        id: "1",
        createdById: "u1",
        createdByName: "Ahmed",
        createdAt: "2026-07-10T00:00:00.000Z",
      }),
      issue({
        id: "2",
        createdById: "u1",
        createdByName: "Ahmed",
        createdAt: "2026-06-10T00:00:00.000Z",
      }),
    ];
    const metrics = computeEmployeeMetrics(issues, {}, false, NOW);
    assert.equal(metrics.summary.previousMonth, 1);
    assert.equal(metrics.ranking[0]?.previousMonth, 1);
  });

  it("computes MoM on each ranking row", () => {
    const issues = [
      issue({
        id: "1",
        createdById: "u1",
        createdByName: "Ahmed",
        createdAt: "2026-08-02T00:00:00.000Z",
      }),
      issue({
        id: "2",
        createdById: "u1",
        createdByName: "Ahmed",
        createdAt: "2026-08-03T00:00:00.000Z",
      }),
      issue({
        id: "3",
        createdById: "u1",
        createdByName: "Ahmed",
        createdAt: "2026-07-02T00:00:00.000Z",
      }),
    ];
    const metrics = computeEmployeeMetrics(issues, {}, false, NOW);
    assert.equal(metrics.ranking[0]?.thisMonth, 2);
    assert.equal(metrics.ranking[0]?.previousMonth, 1);
    assert.equal(metrics.ranking[0]?.momChange, 100);
  });

  it("sets MoM to null when previous month is 0", () => {
    const issues = [
      issue({
        id: "1",
        createdById: "u1",
        createdByName: "Ahmed",
        createdAt: "2026-08-02T00:00:00.000Z",
      }),
    ];
    const metrics = computeEmployeeMetrics(issues, {}, false, NOW);
    assert.equal(metrics.ranking[0]?.previousMonth, 0);
    assert.equal(metrics.ranking[0]?.momChange, null);
  });

  it("ranks multiple employees by all-time descending", () => {
    const issues = [
      issue({ id: "1", createdById: "u2", createdByName: "Sara" }),
      issue({ id: "2", createdById: "u1", createdByName: "Ahmed" }),
      issue({ id: "3", createdById: "u1", createdByName: "Ahmed" }),
      issue({ id: "4", createdById: "u3", createdByName: "Omar" }),
    ];
    const metrics = computeEmployeeMetrics(issues, {}, false, NOW);
    assert.equal(metrics.summary.employeeCount, 3);
    assert.deepEqual(
      metrics.ranking.map((r) => r.name),
      ["Ahmed", "Omar", "Sara"],
    );
    assert.equal(metrics.ranking[0]?.rank, 1);
    assert.equal(metrics.kpis.find((k) => k.id === "employees")?.value, 3);
  });

  it("respects createdBy employee filtering already applied to the issue list", () => {
    const issues = [
      issue({ id: "1", createdById: "u1", createdByName: "Ahmed" }),
      issue({ id: "2", createdById: "u1", createdByName: "Ahmed" }),
    ];
    const metrics = computeEmployeeMetrics(issues, { createdBy: "Ahmed" }, false, NOW);
    assert.equal(metrics.ranking.length, 1);
    assert.equal(metrics.ranking[0]?.name, "Ahmed");
    assert.equal(metrics.baseFilters.createdBy, "Ahmed");
    assert.equal(metrics.ranking[0]?.drill.filters.createdBy, "Ahmed");
  });

  it("copies date filters into employee drills", () => {
    const issues = [
      issue({
        id: "1",
        createdById: "u1",
        createdByName: "Ahmed",
        createdAt: "2026-08-05T00:00:00.000Z",
        vehicleNumber: "V9",
      }),
    ];
    const metrics = computeEmployeeMetrics(
      issues,
      {
        createdFrom: "2026-08-01T00:00:00.000Z",
        createdTo: "2026-08-31T23:59:59.999Z",
        vehicleNumber: "V9",
      },
      false,
      NOW,
    );
    assert.equal(metrics.summary.totalIssues, 1);
    assert.equal(metrics.ranking[0]?.drill.filters.vehicleNumber, "V9");
    assert.equal(metrics.ranking[0]?.drill.filters.createdFrom, "2026-08-01T00:00:00.000Z");
    assert.equal(metrics.ranking[0]?.drill.requireCreatedById, "u1");
  });

  it("excludes soft-deleted issues", () => {
    const issues = [
      issue({ id: "1", createdById: "u1", createdByName: "Ahmed" }),
      issue({
        id: "2",
        createdById: "u1",
        createdByName: "Ahmed",
        deletedAt: "2026-08-02T00:00:00.000Z",
      }),
    ];
    const metrics = computeEmployeeMetrics(issues, {}, false, NOW);
    assert.equal(metrics.summary.totalIssues, 1);
    assert.equal(metrics.ranking[0]?.allTime, 1);
    assert.equal(metrics.scannedIssues, 2);
  });

  it("picks the all-time top resolver", () => {
    const issues = [
      issue({
        id: "1",
        createdById: "u1",
        createdByName: "Ahmed",
        createdAt: "2026-07-02T00:00:00.000Z",
      }),
      issue({
        id: "2",
        createdById: "u1",
        createdByName: "Ahmed",
        createdAt: "2026-06-02T00:00:00.000Z",
      }),
      issue({
        id: "3",
        createdById: "u2",
        createdByName: "Sara",
        createdAt: "2026-08-02T00:00:00.000Z",
      }),
    ];
    const metrics = computeEmployeeMetrics(issues, {}, false, NOW);
    assert.equal(metrics.topResolver?.name, "Ahmed");
    assert.equal(metrics.topResolver?.allTime, 2);
    assert.equal(metrics.topResolver?.thisMonth, 0);
  });

  it("picks a separate top resolver for this month", () => {
    const issues = [
      issue({
        id: "1",
        createdById: "u1",
        createdByName: "Ahmed",
        createdAt: "2026-07-02T00:00:00.000Z",
      }),
      issue({
        id: "2",
        createdById: "u1",
        createdByName: "Ahmed",
        createdAt: "2026-06-02T00:00:00.000Z",
      }),
      issue({
        id: "3",
        createdById: "u2",
        createdByName: "Sara",
        createdAt: "2026-08-02T00:00:00.000Z",
      }),
    ];
    const metrics = computeEmployeeMetrics(issues, {}, false, NOW);
    assert.equal(metrics.topResolverThisMonth?.name, "Sara");
    assert.equal(metrics.topResolverThisMonth?.thisMonth, 1);
    assert.notEqual(metrics.topResolver?.id, metrics.topResolverThisMonth?.id);
  });

  it("computes percentage of total issues", () => {
    const issues = [
      issue({ id: "1", createdById: "u1", createdByName: "Ahmed" }),
      issue({ id: "2", createdById: "u1", createdByName: "Ahmed" }),
      issue({ id: "3", createdById: "u2", createdByName: "Sara" }),
    ];
    const metrics = computeEmployeeMetrics(issues, {}, false, NOW);
    assert.equal(metrics.ranking[0]?.percentOfTotal, 66.7);
    assert.equal(metrics.ranking[1]?.percentOfTotal, 33.3);
  });

  it("returns empty metrics when there are no issues", () => {
    const metrics = computeEmployeeMetrics([], {}, false, NOW);
    assert.equal(metrics.empty, true);
    assert.equal(metrics.summary.totalIssues, 0);
    assert.equal(metrics.summary.employeeCount, 0);
    assert.equal(metrics.topResolver, null);
    assert.equal(metrics.topResolverThisMonth, null);
    assert.deepEqual(metrics.ranking, []);
    assert.equal(metrics.kpis.find((k) => k.id === "total")?.value, 0);
  });

  it("groups missing created_by as unassigned and drills with empty-created-by post-filter", () => {
    const issues = [
      issue({ id: "1", createdById: null, createdByName: null }),
      issue({ id: "2", createdById: "u1", createdByName: "Ahmed" }),
    ];
    const metrics = computeEmployeeMetrics(issues, {}, false, NOW);
    const unassigned = metrics.ranking.find((r) => r.id === UNASSIGNED_EMPLOYEE_ID);
    assert.ok(unassigned);
    assert.equal(unassigned!.allTime, 1);
    assert.equal(unassigned!.drill.requireEmptyCreatedBy, true);
    const matched = filterIssuesForDrill(issues, unassigned!.drill);
    assert.deepEqual(
      matched.map((i) => i.id),
      ["1"],
    );
  });

  it("employee drill uses created_by identity post-filter", () => {
    const issues = [
      issue({ id: "1", createdById: "u1", createdByName: "Ahmed" }),
      issue({ id: "2", createdById: "u2", createdByName: "Ahmed Ali" }),
    ];
    const metrics = computeEmployeeMetrics(issues, {}, false, NOW);
    const ahmed = metrics.ranking.find((r) => r.id === "u1")!;
    const matched = filterIssuesForDrill(issues, ahmed.drill);
    assert.deepEqual(
      matched.map((i) => i.id),
      ["1"],
    );
    assert.equal(ahmed.drill.requireCreatedById, "u1");
    assert.equal(ahmed.drill.filters.createdById, "u1");
  });

  it("does not attribute Ahmed Ali issues to Ahmed when scoped by createdById", () => {
    const issues = [
      issue({ id: "1", createdById: "u1", createdByName: "Ahmed" }),
      issue({ id: "2", createdById: "u2", createdByName: "Ahmed Ali" }),
    ];
    const scoped = issues.filter((row) => (row.createdById ?? "").trim() === "u1");
    const metrics = computeEmployeeMetrics(
      scoped,
      { createdBy: "Ahmed", createdById: "u1" },
      false,
      NOW,
    );
    assert.equal(metrics.summary.totalIssues, 1);
    assert.equal(metrics.ranking.length, 1);
    assert.equal(metrics.ranking[0]?.id, "u1");
    assert.equal(metrics.ranking[0]?.allTime, 1);
    assert.equal(metrics.ranking[0]?.percentOfTotal, 100);
  });
});
