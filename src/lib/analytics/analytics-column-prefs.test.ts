import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getDefaultIssueColumnOrder,
  ISSUES_TABLE_COLUMNS,
  ISSUES_TABLE_GROUPS,
} from "@/config/issues-table-config";
import {
  moveColumnId,
  sanitizeColumnOrder,
  sanitizeVisibleIds,
} from "@/lib/issues/column-order";
import {
  ANALYTICS_COLUMN_PREFS_STORAGE_KEY,
  ISSUES_COLUMN_PREFS_STORAGE_KEY,
} from "@/lib/issues/column-prefs-keys";
import { LOCKED_COLUMN_KEYS } from "@/lib/issue-row-utils";
import { ISSUES_TABLE_COLUMNS as EXPORT_COLS } from "@/config/issues-table-config";
import { buildIssueExportTable } from "@/lib/issues/export-pipeline";
import type { Issue } from "@/types/issue";

describe("Analytics column prefs vs Issues Manager", () => {
  const defaultOrder = getDefaultIssueColumnOrder();

  it("Analytics default order matches Issues Manager column order", () => {
    assert.deepEqual(
      sanitizeColumnOrder(undefined, defaultOrder),
      defaultOrder,
    );
    assert.deepEqual(
      ISSUES_TABLE_GROUPS.flatMap((g) => g.columns.map((c) => c.id)),
      defaultOrder,
    );
    assert.deepEqual(
      ISSUES_TABLE_COLUMNS.map((c) => c.id),
      defaultOrder,
    );
  });

  it("uses separate persistence keys so Analytics cannot overwrite Issues", () => {
    assert.notEqual(ANALYTICS_COLUMN_PREFS_STORAGE_KEY, ISSUES_COLUMN_PREFS_STORAGE_KEY);
    assert.ok(ANALYTICS_COLUMN_PREFS_STORAGE_KEY.includes("analytics"));
    assert.ok(ISSUES_COLUMN_PREFS_STORAGE_KEY.includes("issues"));
  });

  it("can reorder Analytics order without mutating Issues default order", () => {
    const issuesOrder = [...defaultOrder];
    const analyticsOrder = moveColumnId(defaultOrder, "ssdIssue", "vehicleNumber");
    assert.notDeepEqual(analyticsOrder, issuesOrder);
    // Issues default array was not mutated.
    assert.deepEqual(issuesOrder, defaultOrder);
    assert.equal(analyticsOrder.indexOf("ssdIssue"), defaultOrder.indexOf("vehicleNumber"));
    assert.ok(analyticsOrder.includes("vehicleNumber"));
  });

  it("restores / normalizes a saved Analytics order (drops invalid, appends new)", () => {
    // Simulate older Analytics prefs that only knew a subset + a removed id.
    const saved = ["ssdIssue", "obsoleteColumn", "vehicleNumber", "ssdIssue"];
    const normalized = sanitizeColumnOrder(saved, defaultOrder);
    assert.equal(normalized[0], "ssdIssue");
    assert.equal(normalized[1], "vehicleNumber");
    assert.ok(!normalized.includes("obsoleteColumn"));
    assert.equal(new Set(normalized).size, normalized.length);
    // Every current Issues column is present.
    for (const id of defaultOrder) {
      assert.ok(normalized.includes(id), `missing ${id}`);
    }
    // Newly introduced columns (anything after the saved subset) appear in Issues default order.
    const tail = normalized.slice(2);
    const expectedTail = defaultOrder.filter((id) => id !== "ssdIssue" && id !== "vehicleNumber");
    assert.deepEqual(tail, expectedTail);
  });

  it("never duplicates column ids after sanitize", () => {
    const messy = [...defaultOrder, ...defaultOrder, "ghost"];
    const cleaned = sanitizeColumnOrder(messy, defaultOrder);
    assert.equal(cleaned.length, defaultOrder.length);
    assert.equal(new Set(cleaned).size, cleaned.length);
  });

  it("visibility sanitize keeps locked columns and ignores unknowns", () => {
    const visible = sanitizeVisibleIds(
      ["ssdIssue", "ghost", "description"],
      defaultOrder,
      LOCKED_COLUMN_KEYS,
    );
    assert.ok(visible.includes("ssdIssue"));
    assert.ok(visible.includes("description"));
    assert.ok(!visible.includes("ghost"));
    for (const locked of LOCKED_COLUMN_KEYS) {
      if (defaultOrder.includes(locked)) {
        assert.ok(visible.includes(locked));
      }
    }
  });

  it("export still uses full Issues column set (not screen visibility)", () => {
    const issue: Issue = {
      id: "1",
      deviceId: "d1",
      issueType: "General",
      motherboardIssue: "",
      pmmIssue: "",
      ssdIssue: "ATA",
      otherIssue: "",
      description: "test",
      createdAt: "2026-08-01T00:00:00.000Z",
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
    };
    // Pass all Issues columns — even if screen hid most of them.
    const table = buildIssueExportTable([issue], EXPORT_COLS);
    assert.ok(table.columnIds.includes("ssdIssue"));
    assert.ok(table.columnIds.includes("description"));
    assert.ok(table.columnIds.includes("vehicleNumber"));
    assert.ok(table.columnIds.includes("jordanReportUrl"));
    assert.ok(!table.columnIds.includes("_rowNum"));
    assert.equal(table.rows.length, 1);
    // Complete export: every exportable Issues column is present.
    assert.equal(table.columnIds.length, EXPORT_COLS.filter((c) => c.id !== "_rowNum").length);
  });
});
