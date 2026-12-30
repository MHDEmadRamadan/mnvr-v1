/** Unstyled Excel file with the same values as the CSV. Used by the tests to compare the two formats. */
import * as XLSX from "xlsx";
import type { IssueExportTable } from "@/lib/issues/export-pipeline";

function autoColumnWidths(table: IssueExportTable): { wch: number }[] {
  return table.headers.map((header, colIndex) => {
    let max = header.length;
    for (const row of table.rows) {
      const cell = row[colIndex];
      const len = cell == null ? 0 : String(cell).length;
      if (len > max) max = len;
    }
    return { wch: Math.min(48, Math.max(10, max + 2)) };
  });
}

export function buildPlainIssueXlsxArrayBuffer(table: IssueExportTable): ArrayBuffer {
  const sheetData = [table.headers, ...table.rows.map((row) => row.map((cell) => cell))];
  const sheet = XLSX.utils.aoa_to_sheet(sheetData);
  sheet["!cols"] = autoColumnWidths(table);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Issues");
  return XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}
