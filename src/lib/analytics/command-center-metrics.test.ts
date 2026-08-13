import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Issue } from "@/types/issue";
import {
  buildPairRows,
  fieldHasValue,
  filterIssuesForDrill,
  issueHasAnyReplacement,
  parseDrill,
  serializeDrill,
  topFailurePhrase,
} from "@/lib/analytics/analytics-core";
import { computeCommandCenterMetrics } from "@/lib/analytics/command-center-metrics";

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

describe("analytics-core", () => {
  it("detects non-empty failure fields", () => {
    assert.equal(fieldHasValue(issue({ id: "1", pmmIssue: "  fail  " }), "pmmIssue"), true);
    assert.equal(fieldHasValue(issue({ id: "2", pmmIssue: "   " }), "pmmIssue"), false);
  });

  it("detects any active replacement without double-counting helpers", () => {
    assert.equal(issueHasAnyReplacement(issue({ id: "1" })), false);
    assert.equal(issueHasAnyReplacement(issue({ id: "2", ssd: "NEW" })), true);
    assert.equal(issueHasAnyReplacement(issue({ id: "3", pmmReplaced: true })), true);
  });

  it("builds chronic pairs from shared repeat_count", () => {
    const rows = buildPairRows(
      [
        issue({ id: "a", vehicleNumber: "V1", deviceImei: "111", repeatCount: 5 }),
        issue({ id: "b", vehicleNumber: "V1", deviceImei: "111", repeatCount: 5, jordanReported: true }),
        issue({ id: "c", vehicleNumber: "V2", deviceImei: "222", repeatCount: 2 }),
      ],
      4,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.vehicleNumber, "V1");
    assert.equal(rows[0]?.issueCountInScope, 2);
    assert.equal(rows[0]?.jordanCount, 1);
  });

  it("round-trips drill serialization", () => {
    const drill = {
      title: "SSD Issues",
      breadcrumb: ["Analytics", "SSD"],
      filters: {},
      requireNonEmpty: "ssdIssue" as const,
      trust: "trusted" as const,
    };
    const parsed = parseDrill(serializeDrill(drill));
    assert.equal(parsed?.title, "SSD Issues");
    assert.equal(parsed?.requireNonEmpty, "ssdIssue");
  });

  it("filters drill requireNonEmpty", () => {
    const filtered = filterIssuesForDrill(
      [issue({ id: "1", ssdIssue: "CRC" }), issue({ id: "2", ssdIssue: "" })],
      {
        title: "SSD",
        breadcrumb: [],
        filters: {},
        requireNonEmpty: "ssdIssue",
      },
    );
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0]?.id, "1");
  });
});

describe("command-center-metrics", () => {
  it("builds clickable KPIs and failure category counts", () => {
    const metrics = computeCommandCenterMetrics(
      [
        issue({
          id: "1",
          ssdIssue: "Bad Block",
          pmmIssue: "Offline",
          jordanReported: true,
          ssd: "USED",
          repeatCount: 6,
          createdAt: "2026-08-05T10:00:00.000Z",
        }),
        issue({
          id: "2",
          motherboardIssue: "No power",
          repeatCount: 1,
          createdAt: "2026-07-05T10:00:00.000Z",
        }),
        issue({
          id: "3",
          ssdIssue: "Bad Block",
          vehicleNumber: "V1",
          deviceImei: "111",
          repeatCount: 6,
          createdAt: "2026-08-06T10:00:00.000Z",
        }),
      ],
      {},
      false,
      new Date("2026-08-11T12:00:00.000Z"),
    );

    assert.equal(metrics.kpis.find((k) => k.id === "total")?.value, 3);
    assert.equal(metrics.failureCategories.find((c) => c.field === "ssdIssue")?.count, 2);
    assert.equal(metrics.failureCategories.find((c) => c.field === "pmmIssue")?.count, 1);
    assert.equal(metrics.kpis.find((k) => k.id === "jordan")?.value, 1);
    assert.ok((metrics.kpis.find((k) => k.id === "replacementRate")?.value ?? 0) > 0);
    assert.equal(metrics.kpis.find((k) => k.id === "chronicPairs")?.value, 1);
    assert.equal(metrics.kpis.find((k) => k.id === "chronicPairs")?.drill.view, "pairs");
    assert.equal(
      metrics.failureCategories.find((c) => c.field === "ssdIssue")?.drill.requireNonEmpty,
      "ssdIssue",
    );
    assert.equal(topFailurePhrase([
      issue({ id: "1", ssdIssue: "Bad Block" }),
      issue({ id: "2", ssdIssue: "Bad Block" }),
    ])?.label, "SSD: Bad Block");
  });
});
