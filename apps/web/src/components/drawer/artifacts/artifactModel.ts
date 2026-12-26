import type { SwarmArtifact, SwarmArtifactResult } from "~/api/types";

/** What the reader shows of one file, the same as the workspace preview. */
export const READER_LIMIT = 256 * 1024;

/** The core refuses to read a larger artifact. */
export const MAX_ARTIFACT_BYTES = 10 * 1024 * 1024;

export type ArtifactKind = "document" | "image" | "data";

export function artifactKind({ kind, relPath }: Pick<SwarmArtifact, "kind" | "relPath">): ArtifactKind {
  if (kind === "image" || /\.(?:png|jpe?g|webp|gif|svg)$/i.test(relPath)) return "image";
  if (kind === "json" || /\.jsonl?$/i.test(relPath)) return "data";
  return "document";
}

export function groupArtifacts(artifacts: SwarmArtifact[]): Record<ArtifactKind, SwarmArtifact[]> {
  const groups: Record<ArtifactKind, SwarmArtifact[]> = { document: [], image: [], data: [] };
  for (const artifact of artifacts) groups[artifactKind(artifact)].push(artifact);
  for (const group of Object.values(groups)) group.sort((a, b) => b.updatedAt - a.updatedAt);
  return groups;
}

/** A panel tab names an artifact by its path alone. One of another conversation carries that
 * conversation in front; a path never starts with a slash, so the two cannot be confused. */
export function artifactRef(ownSession: string, sessionId: string, relPath: string) {
  return sessionId === ownSession ? relPath : `/${sessionId}/${relPath}`;
}

export interface FoundArtifact {
  sessionId: string;
  artifact: SwarmArtifact;
}

/** The artifact a tab names. One that no list has is still read, so that the core says what is wrong. */
export function findArtifact(ref: string, sources: { sessionId: string; artifacts: SwarmArtifact[] | null }[]): FoundArtifact {
  const [, session, rest] = /^\/([^/]+)\/(.+)$/s.exec(ref) ?? [];
  const relPath = rest ?? ref;
  for (const { sessionId, artifacts } of sources) {
    if (session && session !== sessionId) continue;
    const artifact = artifacts?.find((entry) => entry.relPath === relPath);
    if (artifact) return { sessionId, artifact };
  }
  const name = relPath.split("/").at(-1)!;
  return { sessionId: session ?? sources[0]!.sessionId, artifact: { name, relPath, path: "", kind: "", sizeBytes: 0, updatedAt: 0 } };
}

/** For an `<img>`, where a browser runs no scripts and loads nothing the SVG points to. */
export function svgSrc(text: string) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
}

export function imageSrc({ mime, text, base64 }: Pick<SwarmArtifactResult, "mime" | "text" | "base64">) {
  if (base64 !== null) return `data:${mime};base64,${base64}`;
  return text === null ? null : `data:${mime};charset=utf-8,${encodeURIComponent(text)}`;
}

export function clip(text: string, limit = READER_LIMIT) {
  return text.length > limit ? { text: text.slice(0, limit), truncated: true } : { text, truncated: false };
}

/** Indents valid JSON without rewriting its numbers, which a round trip through `JSON.parse` rounds. */
function indent(json: string, limit: number) {
  let out = "";
  let depth = 0;
  let previous = "";
  for (const [token] of json.matchAll(/"[^"\\]*(?:\\.[^"\\]*)*"|[{}[\],:]|[^\s"{}[\],:]+/g)) {
    const opened = previous === "{" || previous === "[";
    if (token === "}" || token === "]") {
      depth -= 1;
      out += opened ? token : `\n${"  ".repeat(depth)}${token}`;
    } else {
      if (opened || previous === ",") out += `\n${"  ".repeat(depth)}`;
      out += token === ":" ? ": " : token;
      if (token === "{" || token === "[") depth += 1;
    }
    previous = token;
    if (out.length > limit) break;
  }
  return out;
}

function isJson(text: string) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/** Readable JSON, or JSON Lines one record after another. Text that is neither stays as it is. */
export function formatJson(text: string, limit = READER_LIMIT) {
  if (isJson(text)) return clip(indent(text, limit), limit);
  let out = "";
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    if (!isJson(line)) return clip(text, limit);
    out += `${out && "\n"}${indent(line, limit)}`;
    if (out.length > limit) break;
  }
  return clip(out || text, limit);
}
