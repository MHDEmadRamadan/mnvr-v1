import assert from "node:assert/strict";
import { buildPlainIssueXlsxArrayBuffer } from "@/lib/issues/export-plain-xlsx";
import { describe, it } from "node:test";
import * as XLSX from "xlsx";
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
import { resolveVisibleOrderedColumns } from "@/lib/issues/column-order";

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
    deviceTickets: "25465",
    imeiChanged: null,
    simChanged: null,
    deviceChanged: false,
    pmmReplaced: false,
    jordanReported: false,
    ...overrides,
  };
}

const columns: DataTableColumn<Issue>[] = [
  { id: "_rowNum", label: "#", render: () => null },
  { id: "vehicleNumber", label: "Vehicle", render: () => null },
  { id: "deviceImei", label: "IMEI", render: () => null },
  { id: "repeatCount", label: "Repeat Count", render: () => null },
  { id: "deviceTickets", label: "Tickets", render: () => null },
  { id: "issueType", label: "Issue Type", render: () => null },
  { id: "createdAt", label: "Created", render: () => null },
  { id: "description", label: "Description", render: () => null },
];

describe("issues export pipeline", () => {
  it("escapes commas, quotes, and newlines for CSV", () => {
    assert.equal(escapeCsvField("a,b"), '"a,b"');
    assert.equal(escapeCsvField('say "hi"'), '"say ""hi"""');
    assert.equal(escapeCsvField("a\nb"), '"a\nb"');
    assert.equal(escapeCsvField("plain"), "plain");
  });

  it("formats dates consistently in UTC", () => {
    assert.equal(formatExportDateTime("2026-07-11T10:15:00.000Z"), "2026-07-11 10:15:00");
    assert.equal(formatExportDateTime(null), "");
    assert.equal(formatExportDateTime("not-a-date"), "");
  });

  it("exports the actual Jordan report URL, not Open", () => {
    const url = "https://teams.microsoft.com/l/message/19:abc@thread.tacv2/1";
    assert.equal(formatExportCell(sampleIssue({ jordanReportUrl: url }), "jordanReportUrl"), url);
    assert.equal(formatExportCell(sampleIssue({ jordanReported: true }), "jordanReportUrl"), "");
    assert.equal(formatExportCell(sampleIssue({ jordanReported: true }), "jordanReported"), "Yes");
    const table = buildIssueExportTable(
      [sampleIssue({ jordanReported: true, jordanReportUrl: url })],
      [
        { id: "jordanReported", label: "Jordan" },
        { id: "jordanReportUrl", label: "Jordan Report" },
      ],
    );
    assert.deepEqual(table.headers, ["Reported to Jordan", "Jordan Report URL"]);
    assert.deepEqual(table.rows[0], ["Yes", url]);
  });

  it("uses professional headers and omits internal columns", () => {
    const table = buildIssueExportTable([sampleIssue()], columns);
    assert.deepEqual(table.headers, [
      "Vehicle",
      "IMEI",
      "Repeat Count",
      "Tickets",
      "Issue Type",
      "Created At",
      "Description",
    ]);
    assert.ok(!table.columnIds.includes("_rowNum"));
  });

  it("CSV and XLSX follow the resolved visible column order", () => {
    const order = ["vehicleNumber", "issueType", "deviceImei", "description", "createdAt", "repeatCount", "deviceTickets", "_rowNum"];
    const visible = new Set(["vehicleNumber", "issueType", "deviceImei", "description"]);
    const ordered = resolveVisibleOrderedColumns(columns, order, visible);
    assert.deepEqual(
      ordered.map((c) => c.id),
      ["vehicleNumber", "issueType", "deviceImei", "description"],
    );

    const table = buildIssueExportTable([sampleIssue()], ordered);
    assert.deepEqual(table.columnIds, ["vehicleNumber", "issueType", "deviceImei", "description"]);
    assert.deepEqual(table.headers, ["Vehicle", "Issue Type", "IMEI", "Description"]);

    const csv = buildIssueCsvString(table);
    assert.ok(csv.startsWith("Vehicle,Issue Type,IMEI,Description\r\n"));

    const buffer = buildPlainIssueXlsxArrayBuffer(table);
    const wb = XLSX.read(buffer, { type: "array" });
    const sheet = wb.Sheets.Issues;
    assert.equal(sheet.A1?.v, "Vehicle");
    assert.equal(sheet.B1?.v, "Issue Type");
    assert.equal(sheet.C1?.v, "IMEI");
    assert.equal(sheet.D1?.v, "Description");
  });

  it("keeps empty text blank, names missing readings and leaves missing numbers blank", () => {
    const issue = sampleIssue({ motherboardIssue: "", sshStatus: null, pmmSoftware: null, diskHealth: null, powerOnHours: null });
    assert.equal(formatExportCell(issue, "motherboardIssue"), "");
    assert.equal(formatExportCell(issue, "sshStatus"), "Not recorded");
    assert.equal(formatExportCell(issue, "pmmSoftware"), "Not recorded");
    assert.equal(formatExportCell(issue, "diskHealth"), "Not recorded");
    assert.equal(formatExportCell(issue, "powerOnHours"), "");
    assert.equal(formatExportCell(sampleIssue({ powerOnHours: 0 }), "powerOnHours"), 0);
    assert.equal(formatExportCell(sampleIssue({ diskHealth: false }), "diskHealth"), "Unhealthy");
  });

  it("marks readings that fit no single visit, section by section", () => {
    const issue = sampleIssue({ unknownSections: ["storage"], diskHealth: null, powerOnHours: null, sshStatus: true });
    assert.equal(formatExportCell(issue, "diskHealth"), "Visit unknown");
    assert.equal(formatExportCell(issue, "powerOnHours"), "");
    assert.equal(formatExportCell(issue, "sshStatus"), "Yes");
  });

  it("keeps numeric repeat count as a number for Excel typing", () => {
    assert.equal(formatExportCell(sampleIssue({ repeatCount: 4 }), "repeatCount"), 4);
  });

  it("builds CSV with CRLF and escaped description", () => {
    const table = buildIssueExportTable([sampleIssue()], columns);
    const csv = buildIssueCsvString(table);
    assert.ok(csv.includes("Vehicle,IMEI,Repeat Count,Tickets,Issue Type,Created At,Description"));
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

  it("selected 1 row → Excel contains exactly 1 data row with values", () => {
    const table = buildIssueExportTable([sampleIssue()], columns);
    assert.equal(table.rows.length, 1);
    const buffer = buildPlainIssueXlsxArrayBuffer(table);
    const wb = XLSX.read(buffer, { type: "array" });
    const sheet = wb.Sheets.Issues;
    assert.ok(sheet);
    assert.equal(sheet.A1?.v, "Vehicle");
    assert.equal(sheet.A2?.v, "12345");
    assert.equal(sheet.B2?.v, "123456789012345");
    assert.equal(sheet.C2?.v, 3);
    assert.equal(sheet.D2?.v, "25465");
    assert.equal(sheet.E2?.v, "SSD Failure");
    assert.equal(sheet.A3, undefined);
  });

  it("selected multiple rows → Excel contains exactly those rows", () => {
    const issues = [
      sampleIssue({ id: "a", vehicleNumber: "111" }),
      sampleIssue({ id: "b", vehicleNumber: "222" }),
      sampleIssue({ id: "c", vehicleNumber: "333" }),
    ];
    const table = buildIssueExportTable(issues, columns);
    assert.equal(table.rows.length, 3);
    const wb = XLSX.read(buildPlainIssueXlsxArrayBuffer(table), { type: "array" });
    const sheet = wb.Sheets.Issues;
    assert.equal(sheet.A2?.v, "111");
    assert.equal(sheet.A3?.v, "222");
    assert.equal(sheet.A4?.v, "333");
    assert.equal(sheet.A5, undefined);
  });

  it("Excel values match CSV values from the same IssueExportTable", () => {
    const issues = [
      sampleIssue({ vehicleNumber: "V1", deviceImei: "111111111111111", repeatCount: 1 }),
      sampleIssue({ vehicleNumber: "V2", deviceImei: "222222222222222", repeatCount: 5 }),
    ];
    const table = buildIssueExportTable(issues, columns);
    const csvLines = buildIssueCsvString(table).split("\r\n");
    const wb = XLSX.read(buildPlainIssueXlsxArrayBuffer(table), { type: "array" });
    const sheet = wb.Sheets.Issues;

    assert.equal(csvLines.length - 1, table.rows.length);
    for (let r = 0; r < table.rows.length; r++) {
      for (let c = 0; c < table.columnIds.length; c++) {
        const expected = table.rows[r][c];
        const ref = XLSX.utils.encode_cell({ r: r + 1, c });
        assert.equal(sheet[ref]?.v, expected, `mismatch at ${ref}`);
      }
    }
  });

  it("IMEI and vehicle remain string cell values in Excel", () => {
    const table = buildIssueExportTable(
      [sampleIssue({ vehicleNumber: "012345", deviceImei: "123456789012345" })],
      columns,
    );
    const sheet = XLSX.read(buildPlainIssueXlsxArrayBuffer(table), { type: "array" }).Sheets.Issues;
    assert.equal(sheet.A2?.t, "s");
    assert.equal(sheet.B2?.t, "s");
    assert.equal(String(sheet.B2?.v), "123456789012345");
  });
});
