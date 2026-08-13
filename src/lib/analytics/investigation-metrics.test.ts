import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Issue } from "@/types/issue";
import { computeInvestigationMetrics } from "@/lib/analytics/investigation-metrics";
import { filterIssuesForDrill } from "@/lib/analytics/analytics-core";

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

describe("investigation-metrics", () => {
  it("builds category overview with percentages and analysis drills", () => {
    const metrics = computeInvestigationMetrics(
      [
        issue({
          id: "1",
          ssdIssue: "ATA Error",
          jordanReported: true,
          ssd: "USED",
          vehicleNumber: "V1",
          deviceImei: "111",
          repeatCount: 5,
          createdAt: "2026-08-02T00:00:00.000Z",
        }),
        issue({
          id: "2",
          ssdIssue: "ATA Error",
          vehicleNumber: "V1",
          deviceImei: "111",
          repeatCount: 5,
          createdAt: "2026-07-02T00:00:00.000Z",
        }),
        issue({
          id: "3",
          ssdIssue: "CRC Error",
          vehicleNumber: "V2",
          deviceImei: "222",
          ssd: "NEW",
          createdAt: "2026-08-03T00:00:00.000Z",
        }),
        issue({
          id: "4",
          pmmIssue: "Offline",
          vehicleNumber: "V3",
          deviceImei: "333",
          createdAt: "2026-08-04T00:00:00.000Z",
        }),
      ],
      {},
      false,
      new Date("2026-08-11T12:00:00.000Z"),
    );

    const ssdOverview = metrics.overview.find((o) => o.field === "ssdIssue");
    assert.equal(ssdOverview?.count, 3);
    assert.equal(ssdOverview?.percent, 75);
    assert.equal(ssdOverview?.rank, 1);

    const ssd = metrics.categories.ssdIssue;
    assert.equal(ssd.totalIssues, 3);
    assert.equal(ssd.vehiclesAffected, 2);
    assert.equal(ssd.imeisAffected, 2);
    assert.equal(ssd.jordanCount, 1);
    assert.equal(ssd.replacementLinked, 2);
    assert.equal(ssd.replacementUsed, 1);
    assert.equal(ssd.replacementNew, 1);
    assert.equal(ssd.chronicPairCount, 1);
    assert.ok(ssd.phrases[0]?.phrase === "ATA Error");
    assert.ok(ssd.phrases[0]?.cumulativePercent >= ssd.phrases[0]?.percent);
    assert.equal(ssd.drills.jordan.filters.jordanReported, true);
    assert.equal(ssd.drills.jordan.requireNonEmpty, "ssdIssue");
    assert.equal(ssd.drills.chronicPairs.view, "pairs");
    assert.ok(ssd.summaryText.includes("75%"));
    assert.ok(ssd.topVehicles[0]?.drill.requireNonEmpty === "ssdIssue");
    assert.equal(ssd.monthlyTrend.length, 12);
  });

  it("embeds baseFilters into every drill so date scope is preserved", () => {
    const baseFilters = {
      createdFrom: "2026-08-01T00:00:00.000Z",
      createdTo: "2026-08-31T23:59:59.999Z",
      vehicleNumber: "V1",
    };
    // Simulate fetchAnalyticsIssues already applying date+vehicle filters.
    const metrics = computeInvestigationMetrics(
      [
        issue({
          id: "1",
          ssdIssue: "ATA Error",
          vehicleNumber: "V1",
          createdAt: "2026-08-02T00:00:00.000Z",
        }),
      ],
      baseFilters,
      false,
      new Date("2026-08-11T12:00:00.000Z"),
    );

    assert.equal(metrics.baseFilters.createdFrom, baseFilters.createdFrom);
    assert.equal(metrics.categories.ssdIssue.drills.allIssues.filters.createdFrom, baseFilters.createdFrom);
    assert.equal(metrics.categories.ssdIssue.drills.jordan.filters.createdFrom, baseFilters.createdFrom);
    assert.equal(
      metrics.categories.ssdIssue.topVehicles[0]?.drill.filters.createdFrom,
      baseFilters.createdFrom,
    );
    // Prior calendar month has no rows in the scoped set → MoM is null (not a fake +100%).
    assert.equal(metrics.categories.ssdIssue.momChange, null);
  });

  it("phrase drills use exact trimmed match, not contains", () => {
    const issues = [
      issue({ id: "1", ssdIssue: "ATA Error" }),
      issue({ id: "2", ssdIssue: "ATA Error detected" }),
    ];
    const metrics = computeInvestigationMetrics(issues, {}, false, new Date("2026-08-11T12:00:00.000Z"));
    const phrase = metrics.categories.ssdIssue.phrases.find((row) => row.phrase === "ATA Error");
    assert.ok(phrase);
    assert.equal(phrase!.count, 1);
    assert.equal(phrase!.drill.requireExactField, "ssdIssue");
    assert.equal(phrase!.drill.requireExactValue, "ATA Error");
    assert.deepEqual(
      filterIssuesForDrill(issues, phrase!.drill).map((row) => row.id),
      ["1"],
    );
  });
});
