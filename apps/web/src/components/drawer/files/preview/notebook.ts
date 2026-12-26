type Source = string | string[];

export type NotebookOutput =
  | { kind: "text"; text: string; error: boolean }
  | { kind: "image"; mime: string; data: string }
  | { kind: "svg"; text: string }
  | { kind: "html"; html: string }
  | { kind: "markdown"; text: string };

export interface NotebookCell {
  kind: "markdown" | "code" | "raw";
  source: string;
  count: number | null;
  outputs: NotebookOutput[];
}

export interface Notebook {
  language: string;
  cells: NotebookCell[];
}

const text = (source: unknown) => (Array.isArray(source) ? source.join("") : typeof source === "string" ? source : "");

/** Terminals colour their output with escape codes, which only get in the way here. */
const plain = (source: unknown) => text(source).replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "");

const IMAGES = ["image/png", "image/jpeg", "image/gif", "image/webp"];

/** The richest form of an output that can be shown without running anything. */
function rich(data: Record<string, unknown>): NotebookOutput | null {
  const image = IMAGES.find((mime) => data[mime]);
  if (image) return { kind: "image", mime: image, data: text(data[image]).replace(/\s+/g, "") };
  if (data["image/svg+xml"]) return { kind: "svg", text: text(data["image/svg+xml"]) };
  if (data["text/html"]) return { kind: "html", html: text(data["text/html"]) };
  if (data["text/markdown"]) return { kind: "markdown", text: text(data["text/markdown"]) };
  if (data["text/latex"]) return { kind: "markdown", text: text(data["text/latex"]) };
  return data["text/plain"] ? { kind: "text", text: plain(data["text/plain"]), error: false } : null;
}

interface RawOutput {
  output_type?: string;
  name?: string;
  text?: Source;
  data?: Record<string, unknown>;
  ename?: string;
  evalue?: string;
  traceback?: string[];
}

function readOutputs(outputs: RawOutput[]): NotebookOutput[] {
  const read: NotebookOutput[] = [];
  for (const output of outputs) {
    if (output.output_type === "stream") {
      const error = output.name === "stderr";
      const last = read.at(-1);
      if (last?.kind === "text" && last.error === error) last.text += plain(output.text);
      else read.push({ kind: "text", text: plain(output.text), error });
    } else if (output.output_type === "error") {
      const trace = plain((output.traceback ?? []).join("\n"));
      read.push({ kind: "text", text: trace || `${output.ename ?? ""}: ${output.evalue ?? ""}`, error: true });
    } else if (output.data) {
      const shown = rich(output.data);
      if (shown) read.push(shown);
    }
  }
  return read;
}

interface RawCell {
  cell_type?: string;
  source?: Source;
  input?: Source;
  execution_count?: number | null;
  prompt_number?: number | null;
  outputs?: RawOutput[];
}

/** Reads nbformat 4, and the worksheets of nbformat 3. Throws on anything else. */
export function parseNotebook(json: string): Notebook {
  const book = JSON.parse(json) as {
    cells?: RawCell[];
    worksheets?: { cells?: RawCell[] }[];
    metadata?: { language_info?: { name?: string }; kernelspec?: { language?: string } };
  };
  const cells = book.cells ?? book.worksheets?.flatMap((sheet) => sheet.cells ?? []);
  if (!Array.isArray(cells)) throw new Error("Not a Jupyter notebook");
  return {
    language: book.metadata?.language_info?.name ?? book.metadata?.kernelspec?.language ?? "python",
    cells: cells.map((cell) => ({
      kind: cell.cell_type === "markdown" ? "markdown" : cell.cell_type === "code" ? "code" : "raw",
      source: text(cell.source ?? cell.input),
      count: cell.execution_count ?? cell.prompt_number ?? null,
      outputs: readOutputs(cell.outputs ?? []),
    })),
  };
}
