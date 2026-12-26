import type { ToolContent } from "~/api/types";

export type DiffLine = { kind: "add" | "del" | "ctx" | "hunk"; text: string };
/** Line numbers are null where the diff does not say them. */
export type NumberedLine = DiffLine & { oldNo: number | null; newNo: number | null };
export type SplitRow = { hunk: string } | { left: NumberedLine | null; right: NumberedLine | null };

const FILE_HEADER = /^(--- |\+\+\+ |index |(old|new|deleted file|new file) mode |similarity index |dissimilarity index |rename |copy )/;

function parseUnified(unified: string): DiffLine[] {
  const lines = unified.split("\n");
  if (!lines.some((line) => line.startsWith("@@"))) {
    return unified.startsWith("diff --git") ? [] : lines.map((text) => ({ kind: "add", text }));
  }
  if (lines.at(-1) === "") lines.pop();
  const out: DiffLine[] = [];
  // Inside a hunk "--- " is a deleted line that begins with "-- ", such as a SQL comment.
  let inHunk = false;
  for (const line of lines) {
    if (line.startsWith("diff --git")) inHunk = false;
    else if (line.startsWith("@@")) {
      inHunk = true;
      out.push({ kind: "hunk", text: line });
    } else if (!inHunk && FILE_HEADER.test(line)) continue;
    else if (line.startsWith("+")) out.push({ kind: "add", text: line.slice(1) });
    else if (line.startsWith("-")) out.push({ kind: "del", text: line.slice(1) });
    else out.push({ kind: "ctx", text: line.startsWith(" ") ? line.slice(1) : line });
  }
  return out;
}

type Step = { kind: "del" | "add" | "ctx"; a: number; b: number };

/** The shortest way from one list to the other, deletions first; nothing in common when both are huge. */
function align(a: string[], b: string[]): Step[] {
  const out: Step[] = [];
  let i = 0;
  let j = 0;
  if (a.length * b.length <= 4_000_000) {
    const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
    for (let i = a.length - 1; i >= 0; i--)
      for (let j = b.length - 1; j >= 0; j--) dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) out.push({ kind: "ctx", a: i++, b: j++ });
      else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) out.push({ kind: "del", a: i++, b: j });
      else out.push({ kind: "add", a: i, b: j++ });
    }
  }
  while (i < a.length) out.push({ kind: "del", a: i++, b: j });
  while (j < b.length) out.push({ kind: "add", a: i, b: j++ });
  return out;
}

function lineDiff(oldText: string, newText: string): DiffLine[] {
  const a = oldText.split("\n");
  const b = newText.split("\n");
  return align(a, b).map((step) => ({ kind: step.kind, text: step.kind === "add" ? b[step.b]! : a[step.a]! }));
}

const EDIT_SIZE = /^\+(\d+) -(\d+)$/;

export function isEditSize(block: ToolContent) {
  return block.type === "text" && EDIT_SIZE.test(block.text);
}

type Stats = { additions: number; deletions: number };
/** Tool contents keep their identity until they change, and comparing two texts is not cheap. */
const statsCache = new WeakMap<ToolContent[], Stats>();

export function diffStats(content: ToolContent[]): Stats {
  const cached = statsCache.get(content);
  if (cached) return cached;
  const stats: Stats = { additions: 0, deletions: 0 };
  for (const block of content) {
    if (block.type === "omitted") {
      for (const file of block.files) {
        stats.additions += file.additions;
        stats.deletions += file.deletions;
      }
    }
    // agy drops the changes of old edits and keeps only their size.
    const size = block.type === "text" ? EDIT_SIZE.exec(block.text) : null;
    if (size) {
      stats.additions += Number(size[1]);
      stats.deletions += Number(size[2]);
    }
    if (block.type !== "diff") continue;
    for (const line of diffLines(block)) {
      if (line.kind === "add") stats.additions++;
      if (line.kind === "del") stats.deletions++;
    }
  }
  statsCache.set(content, stats);
  return stats;
}

export function diffLines(block: Extract<ToolContent, { type: "diff" }>): DiffLine[] {
  if (block.unified) return parseUnified(block.unified);
  if (block.oldText === null) return (block.newText ?? "").split("\n").map((text) => ({ kind: "add", text }));
  return lineDiff(block.oldText, block.newText ?? "");
}

const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/;

/** What a hunk header says besides its line numbers: usually the enclosing function. */
export function hunkContext(header: string) {
  return HUNK_HEADER.exec(header)?.[3]?.trim() ?? header.replace(/^@@+|@@+$/g, "").trim();
}

const isEndMarker = (line: DiffLine) => line.kind === "ctx" && line.text.startsWith("\\ No newline");

/** Numbers each line from the hunk headers, or from 1 when the diff covers the whole file. */
export function numberLines(lines: DiffLine[]): NumberedLine[] {
  let oldNo: number | null = 1;
  let newNo: number | null = 1;
  return lines.map((line) => {
    if (line.kind === "hunk") {
      const header = HUNK_HEADER.exec(line.text);
      oldNo = header ? Number(header[1]) : null;
      newNo = header ? Number(header[2]) : null;
      return { ...line, oldNo: null, newNo: null };
    }
    if (isEndMarker(line)) return { ...line, oldNo: null, newNo: null };
    const numbered = { ...line, oldNo: line.kind === "add" ? null : oldNo, newNo: line.kind === "del" ? null : newNo };
    if (line.kind !== "add" && oldNo !== null) oldNo += 1;
    if (line.kind !== "del" && newNo !== null) newNo += 1;
    return numbered;
  });
}

/** Rows for the side by side view: each run of changes sets its deletions beside its additions. */
export function pairLines(lines: NumberedLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let removed: NumberedLine[] = [];
  let added: NumberedLine[] = [];
  const flush = () => {
    for (let index = 0; index < Math.max(removed.length, added.length); index += 1) {
      rows.push({ left: removed[index] ?? null, right: added[index] ?? null });
    }
    removed = [];
    added = [];
  };
  for (const line of lines) {
    if (line.kind === "del") removed.push(line);
    else if (line.kind === "add" || (isEndMarker(line) && added.length > 0)) added.push(line);
    else if (isEndMarker(line) && removed.length > 0) removed.push(line);
    else {
      flush();
      rows.push(line.kind === "hunk" ? { hunk: line.text } : { left: line, right: line });
    }
  }
  flush();
  return rows;
}

const squeezed = (line: NumberedLine) => line.text.replace(/\s+/g, "");

/** Shows a line that only changed its whitespace as unchanged, and drops hunks left without a change. */
export function ignoreWhitespace(lines: NumberedLine[]): NumberedLine[] {
  const out: NumberedLine[] = [];
  let removed: NumberedLine[] = [];
  let added: NumberedLine[] = [];
  const flush = () => {
    if (removed.length > 0 && added.length > 0) {
      for (const step of align(removed.map(squeezed), added.map(squeezed))) {
        if (step.kind === "ctx") out.push({ ...added[step.b]!, kind: "ctx", oldNo: removed[step.a]!.oldNo });
        else out.push(step.kind === "del" ? removed[step.a]! : added[step.b]!);
      }
    } else out.push(...removed, ...added);
    removed = [];
    added = [];
  };
  for (const line of lines) {
    if (line.kind === "del") removed.push(line);
    else if (line.kind === "add") added.push(line);
    else if (isEndMarker(line)) continue;
    else {
      flush();
      out.push(line);
    }
  }
  flush();
  const starts = out.flatMap((line, index) => (line.kind === "hunk" ? [index] : []));
  if (starts[0] !== 0) starts.unshift(0);
  return starts
    .map((start, index) => out.slice(start, starts[index + 1]))
    .filter((hunk) => hunk.some((line) => line.kind === "add" || line.kind === "del"))
    .flat();
}
