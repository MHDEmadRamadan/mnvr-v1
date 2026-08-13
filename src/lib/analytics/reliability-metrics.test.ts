import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Issue } from "@/types/issue";
import {
  CHRONIC_REPEAT_THRESHOLD,
  REPEAT_INTENSITY_BANDS,
  bandForScopeCount,
  computeReliabilityMetrics,
} from "@/lib/analytics/reliability-metrics";
import { filterIssuesForDrill, filterPairRowsForDrill, buildPairRows } from "@/lib/analytics/analytics-core";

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

describe("reliability-metrics", () => {
  it("defines intensity bands 1, 2–3, 4–6, 7–9, 10+", () => {
    assert.deepEqual(
      REPEAT_INTENSITY_BANDS.map((b) => b.id),
      ["1", "2-3", "4-6", "7-9", "10+"],
    );
    assert.equal(bandForScopeCount(1).id, "1");
    assert.equal(bandForScopeCount(3).id, "2-3");
    assert.equal(bandForScopeCount(5).id, "4-6");
    assert.equal(bandForScopeCount(8).id, "7-9");
    assert.equal(bandForScopeCount(12).id, "10+");
  });

  it("keeps different IMEIs on the same vehicle as separate pairs", () => {
    const issues = [
      issue({ id: "1", vehicleNumber: "V1", deviceImei: "AAA", repeatCount: 5, ssdIssue: "ATA" }),
      issue({ id: "2", vehicleNumber: "V1", deviceImei: "AAA", repeatCount: 5, ssdIssue: "CRC" }),
      issue({ id: "3", vehicleNumber: "V1", deviceImei: "BBB", repeatCount: 2, pmmIssue: "Offline" }),
    ];
    const metrics = computeReliabilityMetrics(issues, {}, false, new Date("2026-08-11T12:00:00Z"));
    assert.equal(metrics.summary.uniquePairs, 2);
    assert.equal(metrics.summary.chronicPairs, 1);
    assert.equal(metrics.chronicRanking[0]?.deviceImei, "AAA");
  });

  it("uses repeat_count >= 4 as chronic threshold", () => {
    assert.equal(CHRONIC_REPEAT_THRESHOLD, 4);
    const issues = [
      issue({ id: "1", vehicleNumber: "A", deviceImei: "1", repeatCount: 3 }),
      issue({ id: "2", vehicleNumber: "A", deviceImei: "1", repeatCount: 3 }),
      issue({ id: "3", vehicleNumber: "B", deviceImei: "2", repeatCount: 4, jordanReported: true }),
      issue({ id: "4", vehicleNumber: "B", deviceImei: "2", repeatCount: 4 }),
    ];
    const metrics = computeReliabilityMetrics(issues, {}, false);
    assert.equal(metrics.summary.chronicPairs, 1);
    assert.equal(metrics.summary.issuesFromChronicPairs, 2);
    assert.equal(metrics.summary.chronicIssueShare, 50);
    assert.equal(metrics.summary.maxRepeatCount, 4);
  });

  it("respects scoped filters by only aggregating provided issues", () => {
    const august = [
      issue({
        id: "1",
        vehicleNumber: "V9",
        deviceImei: "999",
        repeatCount: 6,
        ssdIssue: "ATA",
        createdAt: "2026-08-05T00:00:00.000Z",
      }),
      issue({
        id: "2",
        vehicleNumber: "V9",
        deviceImei: "999",
        repeatCount: 6,
        ssdIssue: "ATA",
        createdAt: "2026-08-06T00:00:00.000Z",
      }),
    ];
    const metrics = computeReliabilityMetrics(
      august,
      {
        createdFrom: "2026-08-01T00:00:00.000Z",
        createdTo: "2026-08-31T23:59:59.999Z",
        vehicleNumber: "V9",
      },
      false,
    );
    assert.equal(metrics.summary.totalIssues, 2);
    assert.equal(metrics.summary.chronicPairs, 1);
    assert.equal(metrics.baseFilters.vehicleNumber, "V9");
    assert.ok(metrics.categoryChronicMatrix.find((r) => r.shortLabel === "SSD")!.allIssues === 2);
  });

  it("builds category × chronic matrix and pair category drills", () => {
    const issues = [
      issue({
        id: "1",
        vehicleNumber: "V1",
        deviceImei: "111",
        repeatCount: 5,
        ssdIssue: "ATA",
        pmmIssue: "Offline",
      }),
      issue({
        id: "2",
        vehicleNumber: "V1",
        deviceImei: "111",
        repeatCount: 5,
        ssdIssue: "CRC",
      }),
      issue({ id: "3", vehicleNumber: "V2", deviceImei: "222", repeatCount: 1, otherIssue: "Cable" }),
    ];
    const metrics = computeReliabilityMetrics(issues, {}, false);
    const ssd = metrics.categoryChronicMatrix.find((r) => r.shortLabel === "SSD")!;
    assert.equal(ssd.allIssues, 2);
    assert.equal(ssd.chronicPairIssues, 2);
    assert.equal(ssd.chronicShare, 100);
    assert.equal(ssd.drillChronic.repeatCountMin, 4);
    assert.equal(ssd.drillChronic.requireNonEmpty, "ssdIssue");

    const pair = metrics.chronicRanking[0]!;
    assert.equal(pair.ssd, 2);
    assert.equal(pair.pmm, 1);
    assert.equal(pair.drills.ssd.requireNonEmpty, "ssdIssue");
    assert.ok(pair.monthlyTrend.length === 12);
  });

  it("computes intensity bands from in-scope issue counts", () => {
    const issues = [
      ...Array.from({ length: 1 }, (_, i) =>
        issue({ id: `a${i}`, vehicleNumber: "A", deviceImei: "1", repeatCount: 1 }),
      ),
      ...Array.from({ length: 3 }, (_, i) =>
        issue({ id: `b${i}`, vehicleNumber: "B", deviceImei: "2", repeatCount: 3 }),
      ),
      ...Array.from({ length: 5 }, (_, i) =>
        issue({ id: `c${i}`, vehicleNumber: "C", deviceImei: "3", repeatCount: 5 }),
      ),
    ];
    const metrics = computeReliabilityMetrics(issues, {}, false);
    assert.equal(metrics.intensityBands.find((b) => b.id === "1")?.pairCount, 1);
    assert.equal(metrics.intensityBands.find((b) => b.id === "2-3")?.pairCount, 1);
    assert.equal(metrics.intensityBands.find((b) => b.id === "4-6")?.pairCount, 1);
    assert.ok(metrics.intensityBands[0]?.drillPairs.pairScopeCountMin === 1);
  });

  it("handles empty filtered dataset", () => {
    const metrics = computeReliabilityMetrics([], { vehicleNumber: "NONE" }, false);
    assert.equal(metrics.empty, true);
    assert.equal(metrics.summary.totalIssues, 0);
    assert.equal(metrics.summary.chronicPairs, 0);
    assert.deepEqual(metrics.chronicRanking, []);
  });

  it("filters issues and pairs for repeat-count drills", () => {
    const issues = [
      issue({ id: "1", vehicleNumber: "V1", deviceImei: "1", repeatCount: 5 }),
      issue({ id: "2", vehicleNumber: "V2", deviceImei: "2", repeatCount: 2 }),
    ];
    const chronic = filterIssuesForDrill(issues, {
      title: "c",
      breadcrumb: [],
      filters: {},
      repeatCountMin: 4,
    });
    assert.equal(chronic.length, 1);

    const pairs = buildPairRows(issues, 1);
    const band = filterPairRowsForDrill(pairs, {
      title: "b",
      breadcrumb: [],
      filters: {},
      view: "pairs",
      pairScopeCountMin: 1,
      pairScopeCountMax: 1,
    });
    assert.equal(band.length, 2);
  });
});
