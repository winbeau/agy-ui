import type { FsEntry } from "~/api/types";
import { ancestors, childPath, splitPath } from "./paths";

export interface FolderFailure {
  code: string | null;
  message: string;
}

export interface Folder {
  entries: FsEntry[] | null;
  loading: boolean;
  failure: FolderFailure | null;
}

/** Folders are keyed by their path inside the root, which itself is "". */
export type Folders = Record<string, Folder>;
export type OpenFolders = Record<string, true>;

export type TreeRow =
  | {
      kind: "entry";
      path: string;
      name: string;
      isDir: boolean;
      depth: number;
      open: boolean;
      loading: boolean;
      position: number;
      siblings: number;
    }
  | { kind: "empty"; path: string; depth: number }
  | { kind: "failure"; path: string; depth: number; failure: FolderFailure };

/** The rows on screen. The root is a row of its own, named after the working folder. */
export function flattenTree(root: string, open: OpenFolders, folders: Folders): TreeRow[] {
  const rows: TreeRow[] = [];
  const folderState = (path: string) => {
    const expanded = !!open[path];
    const folder = folders[path];
    return { open: expanded, loading: expanded && !folder?.entries && !folder?.failure };
  };
  const walk = (parent: string, depth: number) => {
    const folder = folders[parent];
    if (folder?.failure) rows.push({ kind: "failure", path: parent, depth, failure: folder.failure });
    const entries = folder?.entries;
    if (!entries) return;
    if (entries.length === 0) rows.push({ kind: "empty", path: parent, depth });
    entries.forEach(({ name, isDir }, index) => {
      const path = childPath(parent, name);
      const state = isDir ? folderState(path) : { open: false, loading: false };
      rows.push({ kind: "entry", path, name, isDir, depth, ...state, position: index + 1, siblings: entries.length });
      if (state.open) walk(path, depth + 1);
    });
  };
  const state = folderState("");
  rows.push({ kind: "entry", path: "", name: root, isDir: true, depth: 0, ...state, position: 1, siblings: 1 });
  if (state.open) walk("", 1);
  return rows;
}

/** Open folders on screen: a folder stays marked open while a closed one above it hides it. */
export function shownFolders(open: OpenFolders, under = "") {
  return Object.keys(open).filter(
    (path) => (!under || path === under || path.startsWith(`${under}/`)) && ancestors(path).every((folder) => open[folder]),
  );
}

/** Forgets open folders that a fresh listing of `parent` no longer has. */
export function pruneOpen(open: OpenFolders, parent: string, entries: FsEntry[]): OpenFolders {
  const prefix = parent && `${parent}/`;
  const folders = new Set(entries.filter((entry) => entry.isDir).map((entry) => entry.name));
  const paths = Object.keys(open);
  const kept = paths.filter((path) => {
    if (path === parent || !path.startsWith(prefix)) return true;
    return folders.has(path.slice(prefix.length).split("/", 1)[0]!);
  });
  return kept.length === paths.length ? open : Object.fromEntries(kept.map((path) => [path, true as const]));
}

export function sameEntries(a: FsEntry[] | null | undefined, b: FsEntry[]) {
  return !!a && a.length === b.length && a.every((entry, index) => entry.name === b[index]!.name && entry.isDir === b[index]!.isDir);
}

export type TreeStep = { move: string } | { toggle: string } | { open: string };

/** What a key does in the tree. Null leaves the key to whatever surrounds the tree. */
export function treeStep(rows: TreeRow[], active: string | null, key: string): TreeStep | null {
  const index = active === null ? -1 : rows.findIndex((row) => row.kind === "entry" && row.path === active);
  const found = rows[index];
  const row = found?.kind === "entry" ? found : null;
  const seek = (from: number, delta: 1 | -1): TreeStep | null => {
    for (let at = from; at >= 0 && at < rows.length; at += delta) {
      const candidate = rows[at]!;
      if (candidate.kind === "entry") return { move: candidate.path };
    }
    return null;
  };
  switch (key) {
    case "ArrowDown":
      return seek(index + 1, 1) ?? (row ? { move: row.path } : null);
    case "ArrowUp":
      return row ? seek(index - 1, -1) : null;
    case "Home":
      return seek(0, 1);
    case "End":
      return seek(rows.length - 1, -1);
    case "ArrowRight": {
      if (!row) return seek(0, 1);
      if (row.isDir && !row.open) return { toggle: row.path };
      const next = rows[index + 1];
      return { move: row.open && next?.kind === "entry" && next.depth > row.depth ? next.path : row.path };
    }
    case "ArrowLeft":
      if (!row) return null;
      if (row.open) return { toggle: row.path };
      return { move: splitPath(row.path).dir };
    case "Enter":
    case " ":
      if (!row) return null;
      return row.isDir ? { toggle: row.path } : { open: row.path };
    default:
      return null;
  }
}
