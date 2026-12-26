import { useEffect, useMemo, useState } from "react";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { useHighlighter } from "../../../chat/highlight";
import { Markdown } from "../../../chat/Markdown";
import { clip, svgSrc } from "../../artifacts/artifactModel";
import type { Notebook, NotebookCell, NotebookOutput } from "./notebook";
import { sanitizeInline } from "./sanitize";

function Code({ text, language }: { text: string; language: string }) {
  const highlight = useHighlighter();
  const html = useMemo(() => highlight?.(text, language) ?? null, [highlight, text, language]);
  const className = "overflow-x-auto rounded-lg border bg-muted/60 px-3 py-2 font-mono text-xs leading-5 select-text";
  return html === null ? <pre className={className}>{text}</pre> : <pre className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

function HtmlOutput({ html }: { html: string }) {
  const [safe, setSafe] = useState("");
  useEffect(() => {
    let stale = false;
    void sanitizeInline(html).then((clean) => !stale && setSafe(clean));
    return () => {
      stale = true;
    };
  }, [html]);
  return <div className="doc-table overflow-x-auto text-xs select-text" dangerouslySetInnerHTML={{ __html: safe }} />;
}

function Output({ output }: { output: NotebookOutput }) {
  const t = useT();
  switch (output.kind) {
    case "image":
      return <img src={`data:${output.mime};base64,${output.data}`} alt={t("item.image")} className="max-w-full rounded-md bg-white" />;
    case "svg":
      return <img src={svgSrc(output.text)} alt={t("item.image")} className="max-w-full rounded-md bg-white" />;
    case "html":
      return <HtmlOutput html={output.html} />;
    case "markdown":
      return <Markdown text={output.text} fileRefs={false} />;
    case "text": {
      const { text, truncated } = clip(output.text);
      return (
        <>
          <pre className={cn("max-h-96 overflow-auto font-mono text-xs leading-5 whitespace-pre-wrap select-text", output.error && "text-destructive-foreground")}>{text}</pre>
          {truncated ? <p className="text-xs text-muted-foreground">{t("preview.truncated")}</p> : null}
        </>
      );
    }
  }
}

function Cell({ cell, language }: { cell: NotebookCell; language: string }) {
  if (cell.kind === "markdown") {
    return (
      <div className="doc-markdown">
        <Markdown text={cell.source} />
      </div>
    );
  }
  if (cell.kind === "raw") return <pre className="overflow-x-auto font-mono text-xs leading-5 text-muted-foreground select-text">{cell.source}</pre>;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 gap-2">
        <span className="w-9 shrink-0 pt-2 text-right font-mono text-2xs leading-5 tabular-nums text-muted-foreground">[{cell.count ?? " "}]</span>
        <div className="min-w-0 flex-1">
          <Code text={cell.source} language={language} />
        </div>
      </div>
      {cell.outputs.length > 0 ? (
        <div className="ms-11 flex min-w-0 flex-col gap-2 ps-3">
          {cell.outputs.map((output, index) => (
            <Output key={index} output={output} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** A Jupyter notebook as it was saved. Nothing in it runs. */
export function NotebookView({ notebook }: { notebook: Notebook }) {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-5">
      {notebook.cells.map((cell, index) => (
        <div key={index} className="min-w-0 [contain-intrinsic-size:auto_8rem] [content-visibility:auto]">
          <Cell cell={cell} language={notebook.language} />
        </div>
      ))}
    </div>
  );
}
