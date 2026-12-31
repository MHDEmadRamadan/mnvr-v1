/** Unstyled Excel file with the same values as the CSV, and a reader for it. Used by the tests to compare the two formats. */
import ExcelJS from "exceljs";
import type { IssueExportTable } from "@/lib/issues/export-pipeline";

export async function buildPlainIssueXlsxArrayBuffer(table: IssueExportTable): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Issues").addRows([table.headers, ...table.rows]);
  return (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
}

/** Cell values by address ("B2"). An address outside the used cells is undefined. */
export async function readPlainIssueXlsx(buffer: ArrayBuffer): Promise<Record<string, ExcelJS.CellValue | undefined>> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const cells: Record<string, ExcelJS.CellValue | undefined> = {};
  workbook.getWorksheet("Issues")!.eachRow((row) => row.eachCell((cell) => { cells[cell.address] = cell.value; }));
  return cells;
}

/** Address of a cell counted from 0, such as (1, 0) for "A2". */
export function cellAddress(row: number, column: number): string {
  let letters = "";
  for (let n = column + 1; n > 0; n = Math.floor((n - 1) / 26)) letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  return `${letters}${row + 1}`;
}
