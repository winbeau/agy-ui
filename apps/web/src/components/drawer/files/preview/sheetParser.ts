import { read, utils } from "@e965/xlsx";
import { ROW_LIMIT, type TableData, toTable } from "./table";

export interface Sheet {
  name: string;
  table: TableData;
}

/** The visible sheets of a workbook as text, formatted the way the workbook asks for. */
export function parseWorkbook(bytes: ArrayBuffer): Sheet[] {
  const book = read(bytes, { type: "array", dense: true, sheetRows: ROW_LIMIT + 1, cellFormula: false, cellHTML: false, bookVBA: false });
  return book.SheetNames.flatMap((name, index) => {
    const sheet = book.Sheets[name];
    if (!sheet || book.Workbook?.Sheets?.[index]?.Hidden) return [];
    const area = sheet["!ref"] ? utils.decode_range(sheet["!ref"]) : null;
    if (!area) return [{ name, table: toTable([], { header: false }) }];
    area.s = { r: 0, c: 0 };
    const rows = utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false, defval: "", blankrows: true, range: area });
    return [{ name, table: toTable(rows, { header: false }) }];
  });
}
