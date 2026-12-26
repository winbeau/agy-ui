import type { ToolContent } from "~/api/types";
import { type NumberedLine, type SplitRow, diffLines, ignoreWhitespace, numberLines, pairLines } from "../../chat/diffLines";

export type DiffContent = Extract<ToolContent, { type: "diff" }>;
export type DiffRow = NumberedLine | SplitRow;

export interface DiffShape {
  split: boolean;
  hideWhitespace: boolean;
}

const cache = new WeakMap<DiffContent, { shape: string; rows: DiffRow[] }>();

/** The rows of a diff as the panel draws and searches them. Kept for the shape asked for last. */
export function diffRows(block: DiffContent, { split, hideWhitespace }: DiffShape): DiffRow[] {
  const shape = `${split}:${hideWhitespace}`;
  const cached = cache.get(block);
  if (cached?.shape === shape) return cached.rows;
  const numbered = numberLines(diffLines(block));
  const lines = hideWhitespace ? ignoreWhitespace(numbered) : numbered;
  const rows = split ? pairLines(lines) : lines;
  cache.set(block, { shape, rows });
  return rows;
}

/** An edit that replaces a passage does not say where in the file it is; a patch or a whole file does. */
export function knowsLines(block: DiffContent) {
  return !!block.unified || block.oldText === null;
}

/** What a search reads of a row. A line without changes stands on both sides and counts once. */
function searchedTexts(row: DiffRow) {
  if ("hunk" in row) return [];
  if ("left" in row) return row.left === row.right ? [row.right!.text] : [row.left?.text ?? "", row.right?.text ?? ""];
  return row.kind === "hunk" ? [] : [row.text];
}

export function countMatches(rows: DiffRow[], query: string) {
  const needle = query.toLowerCase();
  if (!needle.trim()) return 0;
  let count = 0;
  for (const row of rows) {
    for (const text of searchedTexts(row)) {
      const folded = text.toLowerCase();
      for (let at = folded.indexOf(needle); at >= 0; at = folded.indexOf(needle, at + needle.length)) count += 1;
    }
  }
  return count;
}
