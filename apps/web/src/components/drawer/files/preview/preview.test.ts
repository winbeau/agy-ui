import { readableSymbols } from "./officeHtml";
import { describe, expect, it } from "vitest";
import { binaryView, textView } from "./kinds";
import { parseNotebook } from "./notebook";
import { sandboxDocument } from "./sandbox";
import { parseWorkbook } from "./sheetParser";
import { COLUMN_LIMIT, columnName, columnWidths, delimiterOf, isNumeric, parseDelimited, ROW_LIMIT, toTable } from "./table";

describe("tables", () => {
  it("reads quoted fields, line breaks inside them and either line ending", () => {
    expect(parseDelimited('\ufeffa,"b ""q""",c\r\n"1,5","two\nlines",\n', ",")).toEqual([
      ["a", 'b "q"', "c"],
      ["1,5", "two\nlines", ""],
    ]);
    expect(parseDelimited("a\tb", "\t")).toEqual([["a", "b"]]);
    expect(parseDelimited("a\nb\nc", ",", 2)).toEqual([["a"], ["b"]]);
    expect(parseDelimited("", ",")).toEqual([]);
  });

  it("finds the delimiter", () => {
    expect(delimiterOf("a.tsv", "a,b")).toBe("\t");
    expect(delimiterOf("a.csv", 'x;y;"1,2,3,4"\n')).toBe(";");
    expect(delimiterOf("a.csv", "one column")).toBe(",");
  });

  it("drops empty edges and says when rows or columns are left out", () => {
    expect(toTable([["h", ""], ["1", ""], ["", ""]], { header: true })).toEqual({ header: ["h", ""], rows: [["1", ""]], columns: 1, moreRows: false, moreColumns: false });
    const long = Array.from({ length: ROW_LIMIT + 1 }, () => ["x"]);
    expect(toTable(long, { header: false })).toMatchObject({ moreRows: true, rows: { length: ROW_LIMIT } });
    expect(toTable([Array.from({ length: COLUMN_LIMIT + 1 }, () => "x")], { header: false })).toMatchObject({ columns: COLUMN_LIMIT, moreColumns: true });
    expect(toTable([], { header: true })).toMatchObject({ header: [], rows: [], columns: 0 });
  });

  it("names columns like a spreadsheet and sizes them by their text", () => {
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "ZZ", "AAA"]);
    const [short, long] = columnWidths(toTable([["a", "x".repeat(500)]], { header: false }));
    expect(short).toBe(64);
    expect(long).toBe(320);
  });

  it("tells numbers from text", () => {
    expect(["1", "-1,234.50", "12%", "$3", "(5)", "1e-3"].every(isNumeric)).toBe(true);
    expect(["", "2026-01-02", "a1", "-"].some(isNumeric)).toBe(false);
  });

  it("reads the visible sheets of a workbook", async () => {
    const { utils, write } = await import("@e965/xlsx");
    const book = utils.book_new();
    utils.book_append_sheet(book, utils.sheet_add_aoa(utils.aoa_to_sheet([]), [["n", "when"], [1.5, "x"]], { origin: "B2" }), "Data");
    utils.book_append_sheet(book, utils.aoa_to_sheet([["secret"]]), "Hidden");
    utils.book_append_sheet(book, utils.aoa_to_sheet([]), "Empty");
    book.Workbook = { Sheets: [{}, { Hidden: 1 }, {}] };
    const sheets = parseWorkbook(write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer);
    expect(sheets.map(({ name }) => name)).toEqual(["Data", "Empty"]);
    expect(sheets[0]!.table).toMatchObject({ header: null, columns: 3, rows: [["", "", ""], ["", "n", "when"], ["", "1.5", "x"]] });
    expect(sheets[1]!.table.rows).toEqual([]);
  });
});

describe("notebooks", () => {
  it("reads cells and joins the output of a stream", () => {
    const book = parseNotebook(
      JSON.stringify({
        metadata: { language_info: { name: "julia" } },
        cells: [
          { cell_type: "markdown", source: ["# A\n", "b"] },
          {
            cell_type: "code",
            source: "1+1",
            execution_count: 3,
            outputs: [
              { output_type: "stream", name: "stdout", text: ["a\n"] },
              { output_type: "stream", name: "stdout", text: "\u001b[31mb\u001b[0m" },
              { output_type: "execute_result", data: { "text/plain": "x", "text/html": ["<b>", "x</b>"] } },
              { output_type: "display_data", data: { "image/png": "AA\nBB\n", "text/plain": "fig" } },
              { output_type: "error", ename: "E", evalue: "v", traceback: [] },
            ],
          },
        ],
      }),
    );
    expect(book.language).toBe("julia");
    expect(book.cells[0]).toEqual({ kind: "markdown", source: "# A\nb", count: null, outputs: [] });
    expect(book.cells[1]).toMatchObject({
      count: 3,
      outputs: [
        { kind: "text", text: "a\nb", error: false },
        { kind: "html", html: "<b>x</b>" },
        { kind: "image", mime: "image/png", data: "AABB" },
        { kind: "text", text: "E: v", error: true },
      ],
    });
  });

  it("refuses other JSON", () => {
    expect(() => parseNotebook("{}")).toThrow();
  });
});

describe("previews", () => {
  it("picks a view by name, format and type", () => {
    expect(textView("a/b.MD", null)).toBe("markdown");
    expect(textView("NOTES", "markdown")).toBe("markdown");
    expect(textView("a.rs", "rust")).toBeNull();
    expect(binaryView("a.docx", "docx", "application/octet-stream")).toBe("word");
    expect(binaryView("a.xls", "xls", "application/vnd.ms-excel")).toBe("sheet");
    expect(binaryView("clip", "mp4", "video/mp4")).toBe("video");
    expect(binaryView("a.bin", "bin", "application/octet-stream")).toBeNull();
  });

  it("puts the policy before anything a page can load, and keeps its doctype first", () => {
    const page = sandboxDocument('<!-- x --><!DOCTYPE html><html><head><link rel="stylesheet" href="https://e.com/a.css">', "p{}");
    expect(page).toMatch(/^<!-- x --><!DOCTYPE html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';/);
    expect(page.indexOf("Content-Security-Policy")).toBeLessThan(page.indexOf("https://e.com"));
    expect(sandboxDocument("<p>x")).toMatch(/^<!doctype html><meta charset/);
  });
});

describe("Word bullets", () => {
  it("become characters that any font has", () => {
    expect(readableSymbols('li:before{content:"\\f0b7 \\9"}<p>\uf0fc done</p>')).toBe('li:before{content:"•\\9"}<p>✓ done</p>');
  });
});
