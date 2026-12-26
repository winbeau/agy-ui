export const ROW_LIMIT = 2000;
export const COLUMN_LIMIT = 200;

export interface TableData {
  /** Column headings, or null for a sheet whose columns only have letters. */
  header: string[] | null;
  rows: string[][];
  columns: number;
  /** Rows or columns were left out. */
  moreRows: boolean;
  moreColumns: boolean;
}

/** Reads RFC 4180 text: quoted fields may hold the delimiter, line breaks and doubled quotes. */
export function parseDelimited(text: string, delimiter: string, limit = Number.POSITIVE_INFINITY): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const start = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (let index = start; index < text.length; index += 1) {
    const char = text[index]!;
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else quoted = false;
    } else if (char === '"' && field === "") quoted = true;
    else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      if (rows.length >= limit) return rows;
    } else field += char;
  }
  if (field !== "" || row.length > 0) rows.push([...row, field]);
  return rows;
}

/** The delimiter of a file: tabs in a .tsv, else whichever of the usual ones its first line has most. */
export function delimiterOf(path: string, text: string) {
  if (/\.tsv$/i.test(path)) return "\t";
  const line = text.slice(0, 10_000).split(/\r?\n/, 1)[0]!.replace(/"[^"]*"/g, "");
  const count = (delimiter: string) => line.split(delimiter).length;
  return [",", ";", "\t", "|"].reduce((best, delimiter) => (count(delimiter) > count(best) ? delimiter : best));
}

export function toTable(rows: string[][], { header, moreRows = false }: { header: boolean; moreRows?: boolean }): TableData {
  const body = header ? rows.slice(1) : rows.slice();
  while (body.length > 0 && body.at(-1)!.every((cell) => cell === "")) body.pop();
  const width = (row: string[]) => row.findLastIndex((cell) => cell !== "") + 1;
  const used = Math.max(header && rows[0] ? width(rows[0]) : 0, ...body.map(width), 0);
  return {
    header: header ? (rows[0] ?? []) : null,
    rows: body.slice(0, ROW_LIMIT),
    columns: Math.min(used, COLUMN_LIMIT),
    moreRows: moreRows || body.length > ROW_LIMIT,
    moreColumns: used > COLUMN_LIMIT,
  };
}

/** Spreadsheet letters of a column counted from zero: A, B … Z, AA. */
export function columnName(index: number): string {
  const rest = Math.floor(index / 26);
  return `${rest > 0 ? columnName(rest - 1) : ""}${String.fromCharCode(65 + (index % 26))}`;
}

const SAMPLE = 200;

/** Pixel widths that fit most cells of each column, so that rows leaving the window do not move it. */
export function columnWidths({ header, rows, columns }: TableData) {
  const sample = rows.slice(0, SAMPLE);
  return Array.from({ length: columns }, (_, column) => {
    let widest = 0;
    for (const cell of [header?.[column], ...sample.map((row) => row[column])]) {
      if (!cell) continue;
      let units = 0;
      for (const char of cell.slice(0, 60)) units += char.charCodeAt(0) > 0x2e7f ? 13 : 7.4;
      widest = Math.max(widest, units);
    }
    return Math.round(Math.min(320, Math.max(64, widest + 24)));
  });
}

export function isNumeric(cell: string) {
  return /^[-+(]?[$€£¥]?\d[\d,.\s]*(?:e[-+]?\d+)?%?\)?$/i.test(cell.trim());
}
