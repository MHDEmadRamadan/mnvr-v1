import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Issue } from "@/types/issue";
import type { DataTableColumn } from "@/components/data-table/types";
import {
  buildIssueCsvString,
  buildIssueExportTable,
  escapeCsvField,
  formatExportCell,
  formatExportDateTime,
  issueExportFilename,
} from "@/lib/issues/export-pipeline";

function sampleIssue(overrides: Partial<Issue> = {}): Issue {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    deviceId: "00000000-0000-4000-8000-000000000002",
    issueType: "SSD Failure",
    motherboardIssue: "",
    pmmIssue: "",
    ssdIssue: "Read errors",
    otherIssue: "",
    description: 'Line 1, with comma\nLine 2 "quoted"',
    createdAt: "2026-07-11T10:15:00.000Z",
    repeatCount: 3,
    vehicleNumber: "12345",
    deviceImei: "123456789012345",
    imeiChanged: null,
    simChanged: null,
    deviceChanged: false,
    ...overrides,
  };
}

const columns: DataTableColumn<Issue>[] = [
  { id: "_rowNum", label: "#", render: () => null },
  { id: "vehicleNumber", label: "Vehicle", render: () => null },
  { id: "deviceImei", label: "IMEI", render: () => null },
  { id: "repeatCount", label: "Repeat Count", render: () => null },
  { id: "createdAt", label: "Created", render: () => null },
  { id: "description", label: "Description", render: () => null },
];

describe("issues export pipeline", () => {
  it("escapes commas, quotes, and newlines for CSV", () => {
    assert.equal(escapeCsvField('a,b'), '"a,b"');
    assert.equal(escapeCsvField('say "hi"'), '"say ""hi"""');
    assert.equal(escapeCsvField("a\nb"), '"a\nb"');
    assert.equal(escapeCsvField("plain"), "plain");
  });

  it("formats dates consistently in UTC", () => {
    assert.equal(formatExportDateTime("2026-07-11T10:15:00.000Z"), "2026-07-11 10:15:00");
    assert.equal(formatExportDateTime(null), "");
    assert.equal(formatExportDateTime("not-a-date"), "");
  });

  it("uses professional headers and omits internal columns", () => {
    const table = buildIssueExportTable([sampleIssue()], columns);
    assert.deepEqual(table.headers, [
      "Vehicle",
      "IMEI",
      "Repeat Count",
      "Created At",
      "Description",
    ]);
    assert.ok(!table.columnIds.includes("_rowNum"));
  });

  it("represents empty values as blank strings", () => {
    const issue = sampleIssue({ motherboardIssue: "", sshStatus: null, pmmSoftware: null });
    assert.equal(formatExportCell(issue, "motherboardIssue"), "");
    assert.equal(formatExportCell(issue, "sshStatus"), "");
    assert.equal(formatExportCell(issue, "pmmSoftware"), "");
  });

  it("keeps numeric repeat count as a number for Excel typing", () => {
    assert.equal(formatExportCell(sampleIssue({ repeatCount: 4 }), "repeatCount"), 4);
  });

  it("builds CSV with CRLF and escaped description", () => {
    const table = buildIssueExportTable([sampleIssue()], columns);
    const csv = buildIssueCsvString(table);
    assert.ok(csv.includes("Vehicle,IMEI,Repeat Count,Created At,Description"));
    assert.ok(csv.includes("\r\n"));
    assert.ok(csv.includes('"Line 1, with comma\nLine 2 ""quoted"""'));
  });

  it("names files by scope and format", () => {
    assert.match(issueExportFilename("csv", "filtered"), /^issues-filtered-\d{4}-\d{2}-\d{2}\.csv$/);
    assert.match(
      issueExportFilename("xlsx", "selected", 7),
      /^issues-selected-7-\d{4}-\d{2}-\d{2}\.xlsx$/,
    );
  });
});
