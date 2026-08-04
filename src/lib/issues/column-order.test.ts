import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DataTableColumn, DataTableColumnGroup } from "@/components/data-table/types";
import {
  buildOrderedVisibleGroups,
  moveColumnId,
  resolveVisibleOrderedColumns,
  resolveVisibleOrderedIds,
  sanitizeColumnOrder,
  sanitizeVisibleIds,
} from "@/lib/issues/column-order";

const ALL = ["vehicleNumber", "deviceImei", "issueType", "ssd", "motherboard", "sataCable"];
const LOCKED = new Set(["vehicleNumber", "deviceImei"]);

describe("sanitizeColumnOrder", () => {
  it("preserves default order when saved is missing or invalid", () => {
    assert.deepEqual(sanitizeColumnOrder(null, ALL), ALL);
    assert.deepEqual(sanitizeColumnOrder("bad", ALL), ALL);
    assert.deepEqual(sanitizeColumnOrder([], ALL), ALL);
  });

  it("drops unknown and duplicate ids, appends new columns", () => {
    assert.deepEqual(
      sanitizeColumnOrder(["issueType", "gone", "issueType", "vehicleNumber"], ALL),
      ["issueType", "vehicleNumber", "deviceImei", "ssd", "motherboard", "sataCable"],
    );
  });
});

describe("sanitizeVisibleIds", () => {
  it("merges locked columns and ignores unknowns", () => {
    assert.deepEqual(
      sanitizeVisibleIds(["issueType", "ghost"], ALL, LOCKED),
      ["issueType", "vehicleNumber", "deviceImei"],
    );
  });

  it("keeps locked columns when saved visibility is empty", () => {
    assert.deepEqual(sanitizeVisibleIds([], ALL, LOCKED), ["vehicleNumber", "deviceImei"]);
  });
});

describe("visibility + order interaction", () => {
  it("keeps hidden columns in order and restores them in place", () => {
    const order = ["vehicleNumber", "deviceImei", "issueType", "ssd", "motherboard", "sataCable"];
    const hiddenImei = new Set(["vehicleNumber", "issueType", "ssd", "motherboard", "sataCable"]);
    assert.deepEqual(resolveVisibleOrderedIds(order, hiddenImei), [
      "vehicleNumber",
      "issueType",
      "ssd",
      "motherboard",
      "sataCable",
    ]);
    const shownAgain = new Set([...hiddenImei, "deviceImei"]);
    assert.deepEqual(resolveVisibleOrderedIds(order, shownAgain), order);
  });

  it("reorder while hidden does not drop hidden ids from order", () => {
    const order = ["vehicleNumber", "deviceImei", "issueType", "ssd"];
    const visible = new Set(["vehicleNumber", "issueType", "ssd"]);
    const next = moveColumnId(order, "ssd", "issueType");
    assert.deepEqual(next, ["vehicleNumber", "deviceImei", "ssd", "issueType"]);
    assert.deepEqual(resolveVisibleOrderedIds(next, visible), [
      "vehicleNumber",
      "ssd",
      "issueType",
    ]);
  });
});

describe("moveColumnId", () => {
  it("moves an id to another index", () => {
    assert.deepEqual(moveColumnId(ALL, "deviceImei", "sataCable"), [
      "vehicleNumber",
      "issueType",
      "ssd",
      "motherboard",
      "sataCable",
      "deviceImei",
    ]);
  });

  it("is a no-op for unknown ids", () => {
    assert.deepEqual(moveColumnId(ALL, "nope", "ssd"), ALL);
  });
});

describe("resolveVisibleOrderedColumns", () => {
  it("returns columns in user order for export/table", () => {
    const cols: DataTableColumn<{ id: string }>[] = ALL.map((id) => ({
      id,
      label: id,
      render: () => null,
    }));
    const order = ["vehicleNumber", "ssd", "issueType", "deviceImei", "motherboard", "sataCable"];
    const visible = new Set(["vehicleNumber", "issueType", "ssd", "deviceImei"]);
    assert.deepEqual(
      resolveVisibleOrderedColumns(cols, order, visible).map((c) => c.id),
      ["vehicleNumber", "ssd", "issueType", "deviceImei"],
    );
  });
});

describe("buildOrderedVisibleGroups", () => {
  it("rebuilds contiguous group spans for a flat order", () => {
    const groups: DataTableColumnGroup<{ id: string }>[] = [
      {
        id: "device",
        label: "Device",
        columns: [
          { id: "vehicleNumber", label: "Vehicle", render: () => null },
          { id: "deviceImei", label: "IMEI", render: () => null },
        ],
      },
      {
        id: "issues",
        label: "Issue",
        columns: [{ id: "issueType", label: "Issue Type", render: () => null }],
      },
      {
        id: "repl",
        label: "Replacements",
        columns: [
          { id: "ssd", label: "SSD", render: () => null },
          { id: "motherboard", label: "MB", render: () => null },
        ],
      },
    ];

    const spans = buildOrderedVisibleGroups(groups, [
      "vehicleNumber",
      "issueType",
      "ssd",
      "motherboard",
      "deviceImei",
    ]);

    assert.deepEqual(
      spans.map((s) => ({ label: s.label, ids: s.columns.map((c) => c.id) })),
      [
        { label: "Device", ids: ["vehicleNumber"] },
        { label: "Issue", ids: ["issueType"] },
        { label: "Replacements", ids: ["ssd", "motherboard"] },
        { label: "Device", ids: ["deviceImei"] },
      ],
    );
  });
});
