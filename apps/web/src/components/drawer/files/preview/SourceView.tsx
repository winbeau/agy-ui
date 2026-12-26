import { useEffect, useMemo, useRef } from "react";
import { cn } from "~/lib/utils";
import { useHighlighter } from "../../../chat/highlight";

const PER_LINE_LIMIT = 4000;

/** Splits highlight.js output into lines, closing and reopening spans that cross a line break. */
function splitHighlighted(html: string) {
  const lines: string[] = [];
  const open: string[] = [];
  let current = "";
  let last = 0;
  for (const match of html.matchAll(/<span[^>]*>|<\/span>|\n/g)) {
    const index = match.index ?? 0;
    current += html.slice(last, index);
    last = index + match[0].length;
    if (match[0] === "\n") {
      lines.push(current + "</span>".repeat(open.length));
      current = open.join("");
    } else if (match[0] === "</span>") {
      open.pop();
      current += match[0];
    } else {
      open.push(match[0]);
      current += match[0];
    }
  }
  lines.push(current + html.slice(last));
  return lines;
}

function dropTrailingEmpty(lines: string[]) {
  return lines.length > 1 && lines.at(-1) === "" ? lines.slice(0, -1) : lines;
}

/** Source text with line numbers and, when the language is known, colours. */
export function SourceView({ text, language, line }: { text: string; language: string | undefined; line?: number }) {
  const highlight = useHighlighter();
  const targetRef = useRef<HTMLDivElement>(null);
  const plain = useMemo(() => dropTrailingEmpty(text.split("\n")), [text]);
  const html = useMemo(() => {
    if (!highlight || !language) return null;
    const whole = highlight(text, language);
    if (whole !== null) {
      const lines = dropTrailingEmpty(splitHighlighted(whole));
      if (lines.length === plain.length) return lines;
    }
    if (plain.length > PER_LINE_LIMIT) return null;
    const perLine = plain.map((source) => highlight(source, language));
    return perLine.every((entry) => entry !== null) ? (perLine as string[]) : null;
  }, [highlight, text, language, plain]);

  useEffect(() => {
    if (line) targetRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [line, text]);

  const gutter = `${String(plain.length).length + 1}ch`;
  return (
    <div className="code-wrap-block min-w-max py-2 font-mono text-xs leading-5">
      {plain.map((source, index) => {
        const number = index + 1;
        const target = number === line;
        const lineHtml = html?.[index];
        return (
          <div
            key={index}
            ref={target ? targetRef : undefined}
            className={cn("flex border-l-2 border-transparent", target && "border-info bg-info/15")}
          >
            <span style={{ width: gutter }} className="shrink-0 select-none ps-2 pe-3 text-right tabular-nums text-muted-foreground/60 box-content">
              {number}
            </span>
            {lineHtml !== undefined ? (
              <span className="code-wrap-line min-w-0 whitespace-pre pe-4" dangerouslySetInnerHTML={{ __html: lineHtml || " " }} />
            ) : (
              <span className="code-wrap-line min-w-0 whitespace-pre pe-4">{source || " "}</span>
            )}
          </div>
        );
      })}
    </div>
  );
}
