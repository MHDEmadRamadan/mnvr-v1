import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Issue } from "@/types/issue";
import { computeJordanMetrics } from "@/lib/analytics/jordan-metrics";
import { filterIssuesForDrill } from "@/lib/analytics/analytics-core";
import { CHRONIC_REPEAT_THRESHOLD } from "@/lib/analytics/reliability-metrics";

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

describe("jordan-metrics", () => {
  it("computes KPIs from the scoped issue set only", () => {
    const issues = [
      issue({ id: "1", jordanReported: true, jordanReportNote: "Wait", jordanReviewedBy: "T.J" }),
      issue({ id: "2", jordanReported: true, ssdIssue: "ATA", repeatCount: 5 }),
      issue({ id: "3", jordanReported: false, ssdIssue: "CRC" }),
    ];
    const metrics = computeJordanMetrics(issues, {}, false, new Date("2026-08-11T12:00:00Z"));
    assert.equal(metrics.summary.scopedTotal, 3);
    assert.equal(metrics.summary.jordanReports, 2);
    assert.equal(metrics.summary.jordanReportingRate, 66.7);
    assert.equal(metrics.summary.withNote, 1);
    assert.equal(metrics.summary.withNamedHandler, 1);
    assert.equal(metrics.summary.chronicJordan, 1);
    assert.equal(metrics.kpis.length, 5);
    assert.equal(metrics.drills.allJordan.filters.jordanReported, true);
  });

  it("respects This Month / created date scope already applied to the issue list", () => {
    const augustJordan = issue({
      id: "1",
      jordanReported: true,
      createdAt: "2026-08-05T00:00:00.000Z",
      vehicleNumber: "V9",
    });
    const metrics = computeJordanMetrics(
      [augustJordan],
      {
        createdFrom: "2026-08-01T00:00:00.000Z",
        createdTo: "2026-08-31T23:59:59.999Z",
      },
      false,
      new Date("2026-08-11T12:00:00Z"),
    );
    assert.equal(metrics.summary.jordanReports, 1);
    assert.equal(metrics.baseFilters.createdFrom, "2026-08-01T00:00:00.000Z");
    assert.equal(metrics.drills.allJordan.filters.createdFrom, "2026-08-01T00:00:00.000Z");
    assert.equal(metrics.drills.allJordan.filters.jordanReported, true);
  });

  it("builds clickable category drills with requireNonEmpty", () => {
    const issues = [
      issue({ id: "1", jordanReported: true, ssdIssue: "ATA", pmmIssue: "Offline" }),
      issue({ id: "2", jordanReported: true, ssdIssue: "CRC" }),
      issue({ id: "3", jordanReported: true, motherboardIssue: "Short" }),
    ];
    const metrics = computeJordanMetrics(issues, {}, false);
    const ssd = metrics.categories.find((c) => c.field === "ssdIssue")!;
    assert.equal(ssd.count, 2);
    assert.equal(ssd.percentOfJordan, 66.7);
    assert.equal(ssd.drill.filters.jordanReported, true);
    assert.equal(ssd.drill.requireNonEmpty, "ssdIssue");
  });

  it("ranks top vehicles and IMEIs with Jordan-scoped drills", () => {
    const issues = [
      issue({ id: "1", jordanReported: true, vehicleNumber: "V1", deviceImei: "AAA" }),
      issue({ id: "2", jordanReported: true, vehicleNumber: "V1", deviceImei: "BBB" }),
      issue({ id: "3", jordanReported: true, vehicleNumber: "V2", deviceImei: "AAA" }),
    ];
    const metrics = computeJordanMetrics(issues, {}, false);
    assert.equal(metrics.topVehicles[0]?.label, "V1");
    assert.equal(metrics.topVehicles[0]?.count, 2);
    assert.equal(metrics.topVehicles[0]?.drill.filters.vehicleNumber, "V1");
    assert.equal(metrics.topVehicles[0]?.drill.filters.jordanReported, true);
    assert.equal(metrics.topImeis[0]?.label, "AAA");
    assert.equal(metrics.topImeis[0]?.count, 2);
    assert.equal(metrics.topImeis[0]?.drill.filters.deviceImei, "AAA");
  });

  it("builds monthly trend drills by created_at with jordanReported", () => {
    const issues = [
      issue({ id: "1", jordanReported: true, createdAt: "2026-07-10T00:00:00.000Z" }),
      issue({ id: "2", jordanReported: true, createdAt: "2026-08-02T00:00:00.000Z" }),
      issue({ id: "3", jordanReported: true, createdAt: "2026-08-03T00:00:00.000Z" }),
    ];
    const metrics = computeJordanMetrics(issues, {}, false, new Date("2026-08-11T12:00:00Z"));
    const aug = metrics.monthlyTrend.find((m) => m.key === "2026-08");
    assert.ok(aug);
    assert.equal(aug!.count, 2);
    assert.equal(aug!.drill.filters.jordanReported, true);
    assert.equal(aug!.drill.filters.createdFrom, aug!.from);
    assert.equal(aug!.drill.filters.createdTo, aug!.to);
  });

  it("filters note and named-handler drills via post-filters", () => {
    const issues = [
      issue({
        id: "1",
        jordanReported: true,
        jordanReportNote: "Need firmware",
        jordanReviewedBy: "T.J",
      }),
      issue({ id: "2", jordanReported: true }),
      issue({ id: "3", jordanReported: false, jordanReportNote: "ignored" }),
    ];
    const metrics = computeJordanMetrics(issues, {}, false);
    const noteKpi = metrics.kpis.find((k) => k.id === "withNote")!;
    const handlerKpi = metrics.kpis.find((k) => k.id === "withNamedHandler")!;
    assert.equal(noteKpi.value, 1);
    assert.equal(handlerKpi.value, 1);

    const withNote = filterIssuesForDrill(issues, noteKpi.drill);
    assert.deepEqual(
      withNote.map((i) => i.id),
      ["1"],
    );
    const withHandler = filterIssuesForDrill(issues, handlerKpi.drill);
    assert.deepEqual(
      withHandler.map((i) => i.id),
      ["1"],
    );
  });

  it("uses chronic threshold from reliability for chronic Jordan KPI", () => {
    assert.equal(CHRONIC_REPEAT_THRESHOLD, 4);
    const issues = [
      issue({ id: "1", jordanReported: true, repeatCount: 4 }),
      issue({ id: "2", jordanReported: true, repeatCount: 3 }),
    ];
    const metrics = computeJordanMetrics(issues, {}, false);
    assert.equal(metrics.summary.chronicJordan, 1);
    const chronic = metrics.kpis.find((k) => k.id === "chronicJordan")!;
    assert.equal(chronic.drill.repeatCountMin, 4);
    assert.equal(chronic.drill.filters.jordanReported, true);
  });
});
