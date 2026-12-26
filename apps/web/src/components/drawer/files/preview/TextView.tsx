import { useEffect, useMemo, useState } from "react";
import { fetchWorkspaceFile } from "~/api/client";
import { useT } from "~/i18n";
import { Markdown } from "../../../chat/Markdown";
import { formatJson, svgSrc } from "../../artifacts/artifactModel";
import { DataGrid } from "./DataGrid";
import { ImageView } from "./ImageView";
import type { TextView as View } from "./kinds";
import { NotebookView } from "./NotebookView";
import { parseNotebook } from "./notebook";
import { SandboxFrame } from "./SandboxFrame";
import { SourceView } from "./SourceView";
import { delimiterOf, parseDelimited, ROW_LIMIT, toTable } from "./table";

export interface TextFile {
  name: string;
  text: string;
  language: string | undefined;
  truncated: boolean;
}

/** Views that scroll by themselves and take the whole area. */
export function fillsArea(view: View | null) {
  return view === "table" || view === "html";
}

/** Markdown as a document rather than as a chat message. */
export function DocumentText({ text }: { text: string }) {
  return (
    <div className="doc-markdown mx-auto max-w-3xl px-5 pt-5 pb-10">
      <Markdown text={text} />
    </div>
  );
}

export function TruncatedNote() {
  const t = useT();
  return <p className="sticky bottom-0 border-t bg-background/95 px-4 py-1.5 text-xs text-muted-foreground">{t("preview.truncated")}</p>;
}

/** The whole text of a file whose preview was cut short, for views that need all of it. When the
 * core does not serve the file, the shortened text and its note stay. */
export function useWholeText(cwd: string, path: string, version: number, wanted: boolean) {
  const [state, setState] = useState<{ version: number; text: string | null } | null>(null);
  useEffect(() => {
    if (!wanted) return;
    const controller = new AbortController();
    const settle = (text: string | null) => !controller.signal.aborted && setState({ version, text });
    fetchWorkspaceFile(cwd, path, controller.signal)
      .then((blob) => blob.text())
      .then(settle, () => settle(null));
    return () => controller.abort();
  }, [cwd, path, version, wanted]);
  return { pending: wanted && !state, text: wanted ? (state?.text ?? null) : null };
}

function Table({ name, text, truncated }: TextFile) {
  const table = useMemo(() => {
    const rows = parseDelimited(text, delimiterOf(name, text), ROW_LIMIT + 2);
    // The last line of a shortened text may have lost its end.
    if (truncated && rows.length > 1 && rows.length < ROW_LIMIT + 2) rows.pop();
    return toTable(rows, { header: true, moreRows: truncated });
  }, [name, text, truncated]);
  return <DataGrid data={table} label={name} />;
}

function NotebookFile({ file }: { file: TextFile }) {
  const notebook = useMemo(() => {
    try {
      return parseNotebook(file.text);
    } catch {
      return null;
    }
  }, [file.text]);
  return notebook ? <NotebookView notebook={notebook} /> : <Source {...file} />;
}

function JsonFile({ file }: { file: TextFile }) {
  const shown = useMemo(() => formatJson(file.text), [file.text]);
  return (
    <>
      <SourceView text={shown.text} language="json" />
      {shown.truncated || file.truncated ? <TruncatedNote /> : null}
    </>
  );
}

function Source({ text, language, truncated, line }: TextFile & { line?: number }) {
  return (
    <>
      <SourceView text={text} language={language} line={line} />
      {truncated ? <TruncatedNote /> : null}
    </>
  );
}

/** A text file: as what it describes when `view` is set, else as its source. */
export function TextContent({ file, view, line }: { file: TextFile; view: View | null; line?: number }) {
  switch (view) {
    case "markdown":
      return (
        <>
          <DocumentText text={file.text} />
          {file.truncated ? <TruncatedNote /> : null}
        </>
      );
    case "svg":
      return file.truncated ? <Source {...file} /> : <ImageView src={svgSrc(file.text)} name={file.name} />;
    case "json":
      return <JsonFile file={file} />;
    case "table":
      return <Table {...file} />;
    case "html":
      return (
        <div className="flex h-full flex-col">
          <div className="min-h-0 flex-1">
            <SandboxFrame title={file.name} html={file.text} />
          </div>
          {file.truncated ? <TruncatedNote /> : null}
        </div>
      );
    case "notebook":
      return file.truncated ? <Source {...file} /> : <NotebookFile file={file} />;
    case null:
      return <Source {...file} line={line} />;
  }
}
