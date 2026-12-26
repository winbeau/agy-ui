export type TextView = "markdown" | "svg" | "json" | "table" | "html" | "notebook";
export type BinaryView = "word" | "sheet" | "slides" | "audio" | "video";

function extension(path: string) {
  return /\.([A-Za-z0-9]+)$/.exec(path)?.[1]?.toLowerCase() ?? "";
}

/** How a text file can be shown other than as its source. */
export function textView(path: string, language: string | null): TextView | null {
  switch (extension(path)) {
    case "md":
    case "markdown":
      return "markdown";
    case "svg":
      return "svg";
    case "json":
    case "jsonl":
    case "ndjson":
      return "json";
    case "csv":
    case "tsv":
      return "table";
    case "html":
    case "htm":
      return "html";
    case "ipynb":
      return "notebook";
    default:
      return language === "markdown" ? "markdown" : null;
  }
}

export function binaryView(path: string, format: string, mime: string): BinaryView | null {
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  for (const name of [format.toLowerCase(), extension(path)]) {
    if (/^(?:docx|docm|dotx)$/.test(name)) return "word";
    if (/^(?:xlsx|xls|xlsm|xlsb|ods)$/.test(name)) return "sheet";
    if (/^(?:pptx|pptm|ppsx)$/.test(name)) return "slides";
    if (name === "audio" || name === "video") return name;
  }
  return null;
}
