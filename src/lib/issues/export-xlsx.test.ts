import assert from "node:assert/strict";
import { buildPlainIssueXlsxArrayBuffer } from "@/lib/issues/export-plain-xlsx";
import { describe, it } from "node:test";
import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import type { Issue } from "@/types/issue";
import type { DataTableColumn } from "@/components/data-table/types";
import {
  buildIssueCsvString,
  buildIssueExportTable,
} from "@/lib/issues/export-pipeline";
import {
  buildIssueXlsxArrayBuffer,
  buildColumnGroupSpans,
  excelDisplayValue,
  excelEmptyDisplay,
  formatExcelCellDateTime,
  ISSUE_EXCEL_COLUMN_HEADER_ROW,
  ISSUE_EXCEL_DATA_START_ROW,
  ISSUE_EXCEL_GROUP_HEADER_ROW,
} from "@/lib/issues/export-xlsx";

function sampleIssue(overrides: Partial<Issue> = {}): Issue {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    deviceId: "00000000-0000-4000-8000-000000000002",
    issueType: "Critical SSD Failure",
    motherboardIssue: "",
    pmmIssue: "",
    ssdIssue: "Read errors",
    otherIssue: "",
    description: "Sample",
    createdAt: "2026-07-28T14:35:00.000Z",
    repeatCount: 5,
    vehicleNumber: "12345",
    deviceImei: "123456789012345",
    deviceTickets: "25465",
    imeiChanged: null,
    simChanged: null,
    deviceChanged: false,
    pmmReplaced: false,
    jordanReported: false,
    sshStatus: true,
    flespiStatus: "Open",
    ...overrides,
  };
}

const columns: DataTableColumn<Issue>[] = [
  { id: "vehicleNumber", label: "Vehicle", render: () => null },
  { id: "deviceImei", label: "IMEI", render: () => null },
  { id: "repeatCount", label: "Repeat Count", render: () => null },
  { id: "deviceTickets", label: "Tickets", render: () => null },
  { id: "issueType", label: "Issue Type", render: () => null },
  { id: "flespiStatus", label: "Flespi Status", render: () => null },
  { id: "createdAt", label: "Created", render: () => null },
  { id: "motherboardIssue", label: "Motherboard Issue", render: () => null },
];

describe("issues excel presentation (ExcelJS)", () => {
  it("displays empties as em dash", () => {
    assert.equal(excelEmptyDisplay(""), "—");
    assert.equal(excelEmptyDisplay(null), "—");
    assert.equal(excelEmptyDisplay(0), 0);
  });

  it("formats dates for Excel cells", () => {
    assert.equal(formatExcelCellDateTime("2026-07-28 14:35:00"), "28 Jul 2026\n14:35");
  });

  it("selected 1 row → styled Excel contains that row's values", async () => {
    const prev = process.env.NEXT_PUBLIC_JIRA_BASE_URL;
    process.env.NEXT_PUBLIC_JIRA_BASE_URL = "https://example.atlassian.net/browse/IHD-";
    try {
      const table = buildIssueExportTable([sampleIssue()], columns);
      assert.equal(table.rows.length, 1);
      const buffer = await buildIssueXlsxArrayBuffer(table, {
        generatedBy: "Jane",
        filterSummary: ["Vehicle: 12345"],
        totalRecords: 1,
      });

      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      const sheet = wb.getWorksheet("Issues Report");
      assert.ok(sheet);
      assert.equal(sheet.getCell(1, 1).value, "Issues Report");
      assert.equal(sheet.getCell(4, 2).value, "Jane");

      const dataRow = ISSUE_EXCEL_DATA_START_ROW;
      assert.equal(sheet.getCell(dataRow, 1).value, "12345");
      assert.equal(sheet.getCell(dataRow, 2).value, "123456789012345");
      assert.equal(sheet.getCell(dataRow, 3).value, 5);
      const ticket = sheet.getCell(dataRow, 4).value;
      assert.ok(ticket && typeof ticket === "object" && "text" in ticket);
      assert.equal((ticket as { text: string }).text, "25465");
      assert.equal(sheet.getCell(dataRow, 5).value, "Critical SSD Failure");
      assert.equal(sheet.getCell(dataRow, 8).value, "—");
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_JIRA_BASE_URL;
      else process.env.NEXT_PUBLIC_JIRA_BASE_URL = prev;
    }
  });

  it("selected multiple rows → Excel contains exactly those rows", async () => {
    const issues = [
      sampleIssue({ id: "a", vehicleNumber: "111" }),
      sampleIssue({ id: "b", vehicleNumber: "222" }),
      sampleIssue({ id: "c", vehicleNumber: "333" }),
    ];
    const table = buildIssueExportTable(issues, columns);
    const buffer = await buildIssueXlsxArrayBuffer(table);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const sheet = wb.getWorksheet("Issues Report")!;
    const dataStart = ISSUE_EXCEL_DATA_START_ROW;
    assert.equal(sheet.getCell(dataStart, 1).value, "111");
    assert.equal(sheet.getCell(dataStart + 1, 1).value, "222");
    assert.equal(sheet.getCell(dataStart + 2, 1).value, "333");
    assert.equal(sheet.getCell(dataStart + 3, 1).value, null);
  });

  it("plain Excel (xlsx) values equal CSV / IssueExportTable", () => {
    const issues = [
      sampleIssue({ vehicleNumber: "V1", deviceImei: "111111111111111", repeatCount: 1 }),
      sampleIssue({ vehicleNumber: "V2", deviceImei: "222222222222222", repeatCount: 5 }),
    ];
    const table = buildIssueExportTable(issues, columns);
    const csvLines = buildIssueCsvString(table).split("\r\n");
    assert.equal(csvLines.length - 1, table.rows.length);

    const sheet = XLSX.read(buildPlainIssueXlsxArrayBuffer(table), { type: "array" }).Sheets.Issues;
    for (let r = 0; r < table.rows.length; r++) {
      for (let c = 0; c < table.columnIds.length; c++) {
        const ref = XLSX.utils.encode_cell({ r: r + 1, c });
        assert.equal(sheet[ref]?.v, table.rows[r][c], `mismatch at ${ref}`);
      }
    }
  });

  it("styled Excel display values derive from the same table rows", async () => {
    const table = buildIssueExportTable([sampleIssue()], columns);
    const buffer = await buildIssueXlsxArrayBuffer(table);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const sheet = wb.getWorksheet("Issues Report")!;
    const dataRow = ISSUE_EXCEL_DATA_START_ROW;
    for (let c = 0; c < table.columnIds.length; c++) {
      const { display } = excelDisplayValue(table.rows[0][c], table.columnIds[c]);
      const cellVal = sheet.getCell(dataRow, c + 1).value;
      if (cellVal && typeof cellVal === "object" && "text" in cellVal) {
        assert.equal((cellVal as { text: string }).text, String(display));
      } else {
        assert.equal(cellVal, display);
      }
    }
  });

  it("exports Jordan report URL as a hyperlink with the actual URL text", () => {
    const url = "https://teams.microsoft.com/l/message/19:abc@thread.tacv2/1";
    const { display, hyperlink } = excelDisplayValue(url, "jordanReportUrl");
    assert.equal(display, url);
    assert.equal(hyperlink, url);
    const empty = excelDisplayValue("", "jordanReportUrl");
    assert.equal(empty.display, "—");
    assert.equal(empty.hyperlink, null);
  });

  it("builds merged column group spans from column ids", () => {
    const spans = buildColumnGroupSpans([
      "vehicleNumber",
      "deviceImei",
      "issueType",
      "motherboardIssue",
      "createdAt",
    ]);
    assert.equal(spans.length, 3);
    assert.equal(spans[0].label, "Device");
    assert.equal(spans[0].start, 0);
    assert.equal(spans[0].end, 1);
    assert.equal(spans[1].label, "Issue");
    assert.equal(spans[1].start, 2);
    assert.equal(spans[1].end, 3);
    assert.equal(spans[2].label, "Maintenance");
    assert.equal(spans[2].start, 4);
    assert.equal(spans[2].end, 4);
  });

  it("group header row is merged and column header row has AutoFilter", async () => {
    const table = buildIssueExportTable([sampleIssue()], columns);
    const buffer = await buildIssueXlsxArrayBuffer(table);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const sheet = wb.getWorksheet("Issues Report")!;
    assert.equal(sheet.getCell(ISSUE_EXCEL_GROUP_HEADER_ROW, 1).value, "Device");
    assert.equal(sheet.getCell(ISSUE_EXCEL_GROUP_HEADER_ROW, 5).value, "Issue");
    assert.equal(sheet.getCell(ISSUE_EXCEL_COLUMN_HEADER_ROW, 1).value, "Vehicle");
    assert.equal(sheet.getCell(ISSUE_EXCEL_COLUMN_HEADER_ROW, 5).value, "Issue Type");
    assert.ok(sheet.autoFilter);
    assert.equal(sheet.autoFilter, `A${ISSUE_EXCEL_COLUMN_HEADER_ROW}:H${ISSUE_EXCEL_DATA_START_ROW}`);
    assert.equal(sheet.pageSetup.printTitlesRow, `${ISSUE_EXCEL_COLUMN_HEADER_ROW}:${ISSUE_EXCEL_COLUMN_HEADER_ROW}`);
  });

  it("repeat count and status cells receive conditional fill only", async () => {
    const table = buildIssueExportTable(
      [
        sampleIssue({ repeatCount: 4, flespiStatus: "Open" }),
        sampleIssue({ repeatCount: 1, flespiStatus: "Resolved" }),
      ],
      columns,
    );
    const buffer = await buildIssueXlsxArrayBuffer(table);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const sheet = wb.getWorksheet("Issues Report")!;
    const repeatCol = table.columnIds.indexOf("repeatCount") + 1;
    const statusCol = table.columnIds.indexOf("flespiStatus") + 1;
    const row1 = ISSUE_EXCEL_DATA_START_ROW;
    const row2 = ISSUE_EXCEL_DATA_START_ROW + 1;
    assert.equal(
      (sheet.getCell(row1, repeatCol).fill as { fgColor?: { argb?: string } }).fgColor?.argb,
      "FFFEF3C7",
    );
    assert.equal(
      (sheet.getCell(row1, statusCol).fill as { fgColor?: { argb?: string } }).fgColor?.argb,
      "FFFFEDD5",
    );
    assert.equal(
      (sheet.getCell(row2, statusCol).fill as { fgColor?: { argb?: string } }).fgColor?.argb,
      "FFDCFCE7",
    );
    assert.equal(
      (sheet.getCell(row1, 1).fill as { fgColor?: { argb?: string } }).fgColor?.argb,
      "FFFFFFFF",
    );
  });
});
