import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  defaultFilterState,
  toIssueQueryFilters,
} from "@/lib/issue-filters";
import {
  describeIssueQueryFilters,
  filterSummaryLineKey,
  parseAnalyticsFilters,
  serializeAnalyticsFilters,
  uniqueFilterSummaryLines,
} from "@/lib/analytics/analytics-filters";

describe("analytics filter propagation", () => {
  it("maps Current month (This Month) to createdFrom/createdTo", () => {
    const state = { ...defaultFilterState(), dateMode: "current_month" as const };
    const filters = toIssueQueryFilters(state);
    assert.ok(filters.createdFrom);
    assert.ok(filters.createdTo);
    const from = new Date(filters.createdFrom!);
    const to = new Date(filters.createdTo!);
    assert.equal(from.getUTCDate(), 1);
    assert.equal(from.getUTCHours(), 0);
    assert.ok(to.getTime() > from.getTime());
  });

  it("maps custom range dates", () => {
    const state = {
      ...defaultFilterState(),
      dateMode: "range" as const,
      fromDate: "2026-07-01",
      toDate: "2026-07-31",
    };
    const filters = toIssueQueryFilters(state);
    assert.equal(filters.createdFrom, "2026-07-01T00:00:00.000Z");
    assert.equal(filters.createdTo, "2026-07-31T23:59:59.999Z");
  });

  it("round-trips IssueQueryFilters through analytics serialization", () => {
    const filters = toIssueQueryFilters({
      ...defaultFilterState(),
      dateMode: "current_month",
      vehicleNumber: ["1234"],
      deviceImei: ["999"],
      issueType: ["General"],
    });
    const roundTrip = parseAnalyticsFilters(serializeAnalyticsFilters(filters));
    assert.equal(roundTrip.vehicleNumber, filters.vehicleNumber);
    assert.equal(roundTrip.deviceImei, filters.deviceImei);
    assert.equal(roundTrip.issueType, filters.issueType);
    assert.equal(roundTrip.createdFrom, filters.createdFrom);
    assert.equal(roundTrip.createdTo, filters.createdTo);
  });

  it("describes query filters for print/export headers", () => {
    const lines = describeIssueQueryFilters({
      createdFrom: "2026-08-01T00:00:00.000Z",
      createdTo: "2026-08-31T23:59:59.999Z",
      vehicleNumber: "1234",
      jordanReported: true,
    });
    assert.ok(lines.some((l) => l.startsWith("Date:")));
    assert.ok(lines.some((l) => l.includes("1234")));
    assert.ok(lines.some((l) => l.includes("Jordan")));
  });

  it("round-trips createdById so Employee identity survives the API", () => {
    const filters = {
      createdBy: "Ahmed",
      createdById: "u1",
    };
    const roundTrip = parseAnalyticsFilters(serializeAnalyticsFilters(filters));
    assert.equal(roundTrip.createdBy, "Ahmed");
    assert.equal(roundTrip.createdById, "u1");
    const lines = describeIssueQueryFilters(roundTrip);
    assert.ok(lines.some((l) => l.includes("Created By: Ahmed")));
    assert.ok(lines.some((l) => l.includes("exact created_by")));
  });
});

describe("uniqueFilterSummaryLines", () => {
  it("keeps a single Date: All time", () => {
    assert.deepEqual(uniqueFilterSummaryLines(["Date: All time"]), ["Date: All time"]);
  });

  it("collapses duplicate Date: All time from page + drill summaries", () => {
    assert.deepEqual(
      uniqueFilterSummaryLines(["Date: All time", "Date: All time", "Jordan: Reported"]),
      ["Date: All time", "Jordan: Reported"],
    );
  });

  it("dedupes concatenated describeIssueQueryFilters page + drill (Jordan print bar)", () => {
    const page = describeIssueQueryFilters({});
    const drill = describeIssueQueryFilters({ jordanReported: true });
    const merged = uniqueFilterSummaryLines([...page, ...drill]);
    assert.equal(merged.filter((l) => l === "Date: All time").length, 1);
    assert.ok(merged.includes("Jordan: Reported"));
    const keys = merged.map(filterSummaryLineKey);
    assert.equal(keys.length, new Set(keys).size);
  });

  it("keeps each distinct logical filter once", () => {
    const lines = uniqueFilterSummaryLines([
      "Date: All time",
      "Category: SSD",
      "Employee: Ahmed",
      "Jordan Reported: Yes",
    ]);
    assert.deepEqual(lines, [
      "Date: All time",
      "Category: SSD",
      "Employee: Ahmed",
      "Jordan Reported: Yes",
    ]);
  });

  it("prefers a specific date range over Date: All time", () => {
    assert.deepEqual(
      uniqueFilterSummaryLines([
        "Date: All time",
        "Vehicle: V1",
        "Date: 2026-08-01 → 2026-08-31",
      ]),
      ["Date: 2026-08-01 → 2026-08-31", "Vehicle: V1"],
    );
  });

  it("drops duplicate vehicle lines when page and drill summaries overlap", () => {
    assert.deepEqual(
      uniqueFilterSummaryLines(["Vehicle: V1", "Date: All time", "Vehicle: V1", "Jordan: Reported"]),
      ["Date: All time", "Vehicle: V1", "Jordan: Reported"],
    );
  });

  it("builds stable keys from kind + value, not index", () => {
    assert.equal(filterSummaryLineKey("Date: All time"), "date:all time");
    assert.equal(filterSummaryLineKey("Jordan: Reported"), "jordan:reported");
    assert.equal(filterSummaryLineKey("Jordan: has report note"), "jordan:has report note");
  });
});
