import { type CSSProperties, memo, useMemo } from "react";
import { cn } from "~/lib/utils";
import { type NumberedLine, hunkContext } from "../../chat/diffLines";
import { useHighlighter } from "../../chat/highlight";
import type { DiffRow } from "./diffRows";

type Highlight = ReturnType<typeof useHighlighter>;

/** Longer diffs are cut into chunks that the browser lays out only near the viewport. */
const LONG_DIFF = 400;
const CHUNK_ROWS = 100;
export const ROW_PX = 20;

const BAR = "border-s-3";
const LINE: Record<NumberedLine["kind"], string> = {
  add: "border-success bg-diff-addition",
  del: "border-error bg-diff-deletion",
  ctx: "border-transparent",
  hunk: "",
};
/** Read aloud only: the colours and the bar carry this for the eye. */
const SPOKEN: Partial<Record<NumberedLine["kind"], string>> = { add: "+", del: "−" };

function Line({ line, number, numbers, searched = true, lang, highlight }: { line: NumberedLine; number: number | null; numbers: boolean; searched?: boolean; lang?: string; highlight: Highlight }) {
  const html = highlight?.(line.text, lang);
  const props = {
    "data-find-text": searched ? "" : undefined,
    className: "block whitespace-pre-wrap wrap-anywhere",
  };
  return (
    <div className="flex min-w-0">
      {numbers ? <span className="w-(--gutter) shrink-0 select-none pe-2 text-end tabular-nums text-muted-foreground">{number}</span> : null}
      <div className={cn("min-w-0 flex-1 ps-2 pe-3", BAR, LINE[line.kind])}>
        {SPOKEN[line.kind] ? <span className="sr-only select-none">{SPOKEN[line.kind]}</span> : null}
        {html ? <span {...props} dangerouslySetInnerHTML={{ __html: html }} /> : <span {...props}>{line.text || " "}</span>}
      </div>
    </div>
  );
}

function HunkRow({ header, first }: { header: string; first: boolean }) {
  if (first && /^@@ -[01][, ]/.test(header)) return null;
  return (
    <div className={cn("flex min-h-6 select-none items-center gap-2 bg-muted px-3 text-2xs text-muted-foreground", first ? "border-b" : "border-y")}>
      <span aria-hidden>⋯</span>
      <span className="min-w-0 truncate">{hunkContext(header)}</span>
    </div>
  );
}

const Rows = memo(function Rows({ rows, first, numbers, lang, highlight }: { rows: DiffRow[]; first: boolean; numbers: boolean; lang?: string; highlight: Highlight }) {
  const shared = { numbers, lang, highlight };
  return rows.map((row, index) => {
    if ("hunk" in row) return <HunkRow key={index} header={row.hunk} first={first && index === 0} />;
    if ("left" in row) {
      const { left, right } = row;
      return (
        <div key={index} className="grid grid-cols-2 *:last:border-s">
          {left ? <Line line={left} number={left.oldNo} searched={left !== right} {...shared} /> : <div className="bg-muted" />}
          {right ? <Line line={right} number={right.newNo} {...shared} /> : <div className="bg-muted" />}
        </div>
      );
    }
    if (row.kind === "hunk") return <HunkRow key={index} header={row.text} first={first && index === 0} />;
    return <Line key={index} line={row} number={row.kind === "del" ? row.oldNo : row.newNo} {...shared} />;
  });
});

const highestNumber = (rows: DiffRow[]) =>
  rows.reduce((max, row) => {
    if ("hunk" in row) return max;
    return "left" in row ? Math.max(max, row.left?.oldNo ?? 0, row.right?.newNo ?? 0) : Math.max(max, row.oldNo ?? 0, row.newNo ?? 0);
  }, 0);

/** The rows of one diff: a line number, a bar in the colour of the change, and the wrapped text. */
export const DiffView = memo(function DiffView({ rows, path, numbers = true, className }: { rows: DiffRow[]; path: string; numbers?: boolean; className?: string }) {
  const highlight = useHighlighter();
  const highest = useMemo(() => highestNumber(rows), [rows]);
  const chunks = useMemo(() => {
    if (rows.length <= LONG_DIFF) return [rows];
    return Array.from({ length: Math.ceil(rows.length / CHUNK_ROWS) }, (_, index) => rows.slice(index * CHUNK_ROWS, (index + 1) * CHUNK_ROWS));
  }, [rows]);
  const lang = path.split(".").at(-1);
  return (
    <div className={cn("text-sm", className)}>
      <div
        className="font-mono text-[length:var(--chat-code-size,0.9em)] leading-normal"
        style={{ "--gutter": `calc(${Math.max(2, String(highest).length)}ch + 1rem)` } as CSSProperties}
      >
        {chunks.map((chunk, index) => (
          <div
            key={index}
            className={chunks.length > 1 ? "[content-visibility:auto]" : undefined}
            style={chunks.length > 1 ? { containIntrinsicHeight: `auto ${chunk.length * ROW_PX}px` } : undefined}
          >
            <Rows rows={chunk} first={index === 0} numbers={numbers && highest > 0} lang={lang} highlight={highlight} />
          </div>
        ))}
      </div>
    </div>
  );
});
