"use client";

/**
 * Temporary browser smoke test for Excel export (ExcelJS presentation).
 * Remove after verification.
 */

import { useState } from "react";
import type { Issue } from "@/types/issue";
import type { DataTableColumn } from "@/components/data-table/types";
import {
  buildIssueExportTable,
  buildIssueCsvString,
  buildPlainIssueXlsxArrayBuffer,
} from "@/lib/issues/export-pipeline";
import { buildIssueXlsxBlob, ISSUE_EXCEL_DATA_START_ROW, ISSUE_EXCEL_TITLE_ROWS } from "@/lib/issues/export-xlsx";

const SAMPLE: Issue = {
  id: "00000000-0000-4000-8000-000000000001",
  deviceId: "00000000-0000-4000-8000-000000000002",
  issueType: "SSD Failure",
  motherboardIssue: "",
  pmmIssue: "",
  ssdIssue: "Read errors",
  otherIssue: "",
  description: "Browser smoke test row",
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
};

const COLUMNS: DataTableColumn<Issue>[] = [
  { id: "vehicleNumber", label: "Vehicle", render: () => null },
  { id: "deviceImei", label: "IMEI", render: () => null },
  { id: "repeatCount", label: "Repeat Count", render: () => null },
  { id: "deviceTickets", label: "Tickets", render: () => null },
  { id: "issueType", label: "Issue Type", render: () => null },
  { id: "createdAt", label: "Created", render: () => null },
  { id: "description", label: "Description", render: () => null },
];

export default function ExportSmokePage() {
  const [status, setStatus] = useState("Ready");

  const run = async (mode: "plain" | "styled") => {
    try {
      const table = buildIssueExportTable([SAMPLE], COLUMNS);
      const csv = buildIssueCsvString(table);
      const blob =
        mode === "plain"
          ? new Blob([buildPlainIssueXlsxArrayBuffer(table)], {
              type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            })
          : await buildIssueXlsxBlob(table, {
              generatedBy: "Smoke Test",
              totalRecords: 1,
              filterSummary: ["Smoke"],
            });

      const buf = await blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;

      // Re-parse with ExcelJS / SheetJS so compression cannot hide values.
      let hasImei = false;
      let hasType = false;
      let hasTitle = mode === "plain";
      let dataVehicle: unknown = null;
      if (mode === "styled") {
        const ExcelJS = (await import("exceljs")).default;
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(buf);
        const sheet = wb.getWorksheet("Issues Report");
        const dataRow = ISSUE_EXCEL_DATA_START_ROW;
        dataVehicle = sheet?.getCell(dataRow, 1).value ?? null;
        hasImei = String(sheet?.getCell(dataRow, 2).value ?? "") === "123456789012345";
        hasType = String(sheet?.getCell(dataRow, 5).value ?? "") === "SSD Failure";
        hasTitle = sheet?.getCell(1, 1).value === "Issues Report";
      } else {
        const XLSX = await import("xlsx");
        const sheet = XLSX.read(buf, { type: "array" }).Sheets.Issues;
        dataVehicle = sheet.A2?.v ?? null;
        hasImei = sheet.B2?.v === "123456789012345";
        hasType = sheet.E2?.v === "SSD Failure";
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = mode === "plain" ? "export-smoke-plain.xlsx" : "export-smoke-styled.xlsx";
      a.click();
      URL.revokeObjectURL(url);

      setStatus(
        JSON.stringify(
          {
            mode,
            tableRows: table.rows.length,
            firstRow: table.rows[0],
            csvHasVehicle: csv.includes("12345"),
            blobBytes: buf.byteLength,
            isZip,
            dataVehicle,
            hasImeiInXlsx: hasImei,
            hasTypeInXlsx: hasType,
            hasTitle,
            titleRows: ISSUE_EXCEL_TITLE_ROWS,
            pass:
              isZip &&
              hasImei &&
              hasType &&
              table.rows[0][0] === "12345" &&
              dataVehicle === "12345",
          },
          null,
          2,
        ),
      );
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <main className="mx-auto max-w-2xl p-8 font-sans">
      <h1 className="text-xl font-semibold">Excel export smoke</h1>
      <p className="mt-2 text-sm text-zinc-600">
        Same IssueExportTable as production. Plain = standard xlsx. Styled = ExcelJS presentation.
      </p>
      <div className="mt-6 flex gap-3">
        <button
          type="button"
          className="rounded bg-zinc-900 px-4 py-2 text-sm text-white"
          onClick={() => void run("plain")}
        >
          Download plain Excel
        </button>
        <button
          type="button"
          className="rounded bg-sky-800 px-4 py-2 text-sm text-white"
          onClick={() => void run("styled")}
        >
          Download styled Excel
        </button>
      </div>
      <pre className="mt-6 overflow-auto rounded border bg-zinc-50 p-4 text-xs">{status}</pre>
    </main>
  );
}
