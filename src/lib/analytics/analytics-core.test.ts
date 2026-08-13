import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Issue } from "@/types/issue";
import {
  NO_IMEI_LABEL,
  NO_VEHICLE_LABEL,
  drillNeedsPostFilter,
  filterIssuesForDrill,
  filterPairRowsForDrill,
  scopeIssuesByCreatedById,
  withEntityFilters,
} from "@/lib/analytics/analytics-core";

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

describe("analytics-core entity / post filters", () => {
  it("maps (no vehicle)/(no IMEI) to empty-field post-filters", () => {
    const { filters, extra } = withEntityFilters({}, NO_VEHICLE_LABEL, NO_IMEI_LABEL);
    assert.equal(filters.vehicleNumber, undefined);
    assert.equal(filters.deviceImei, undefined);
    assert.equal(extra.requireEmptyVehicle, true);
    assert.equal(extra.requireEmptyImei, true);
    assert.equal(drillNeedsPostFilter({ title: "t", breadcrumb: [], filters, ...extra }), true);
  });

  it("filters blank vehicle/IMEI rows correctly", () => {
    const rows = [
      issue({ id: "1", vehicleNumber: "", deviceImei: "" }),
      issue({ id: "2", vehicleNumber: "V1", deviceImei: "111" }),
      issue({ id: "3", vehicleNumber: null, deviceImei: "   " }),
    ];
    const blankVehicle = filterIssuesForDrill(rows, {
      title: "blank vehicle",
      breadcrumb: [],
      filters: {},
      requireEmptyVehicle: true,
    });
    assert.deepEqual(
      blankVehicle.map((r) => r.id).sort(),
      ["1", "3"],
    );
    const blankImei = filterIssuesForDrill(rows, {
      title: "blank imei",
      breadcrumb: [],
      filters: {},
      requireEmptyImei: true,
    });
    assert.deepEqual(
      blankImei.map((r) => r.id).sort(),
      ["1", "3"],
    );
  });

  it("pairRequireJordan keeps only pairs with jordan activity", () => {
    const pairs = filterPairRowsForDrill(
      [
        {
          key: "a",
          vehicleNumber: "V1",
          deviceImei: "1",
          repeatCount: 5,
          issueCountInScope: 2,
          jordanCount: 0,
          firstCreatedAt: null,
          lastCreatedAt: null,
        },
        {
          key: "b",
          vehicleNumber: "V2",
          deviceImei: "2",
          repeatCount: 5,
          issueCountInScope: 2,
          jordanCount: 1,
          firstCreatedAt: null,
          lastCreatedAt: null,
        },
      ],
      {
        title: "chronic jordan pairs",
        breadcrumb: [],
        filters: {},
        view: "pairs",
        pairMinRepeat: 4,
        pairRequireJordan: true,
      },
    );
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0]?.key, "b");
  });

  it("scopes issues by exact created_by UUID (not name ILIKE)", () => {
    const rows = [
      issue({ id: "1", createdById: "u1", createdByName: "Ahmed" }),
      issue({ id: "2", createdById: "u2", createdByName: "Ahmed Ali" }),
    ];
    assert.deepEqual(
      scopeIssuesByCreatedById(rows, "u1").map((r) => r.id),
      ["1"],
    );
    assert.equal(
      drillNeedsPostFilter({
        title: "t",
        breadcrumb: [],
        filters: { createdBy: "Ahmed", createdById: "u1" },
      }),
      true,
    );
  });

  it("phrase exact post-filter does not keep contains matches", () => {
    const rows = [
      issue({ id: "1", ssdIssue: "ATA Error" }),
      issue({ id: "2", ssdIssue: "ATA Error detected" }),
    ];
    const matched = filterIssuesForDrill(rows, {
      title: "phrase",
      breadcrumb: [],
      filters: { ssdIssue: "ATA Error" },
      requireExactField: "ssdIssue",
      requireExactValue: "ATA Error",
    });
    assert.deepEqual(
      matched.map((r) => r.id),
      ["1"],
    );
  });
});
