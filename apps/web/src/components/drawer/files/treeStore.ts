import { create } from "zustand";
import { client } from "~/api/client";
import { RpcFailure } from "~/api/protocol";
import { errorMessage } from "~/state/toast";
import { ancestors, joinPath } from "./paths";
import { type Folder, type Folders, type OpenFolders, pruneOpen, sameEntries, shownFolders } from "./treeModel";

const MAX_TREES = 8;

export interface FileTreeState {
  open: OpenFolders;
  folders: Folders;
  active: string | null;
  /** A path to scroll to once its row exists. */
  reveal: string | null;
  scrollTop: number;
}

const FRESH: FileTreeState = { open: { "": true }, folders: {}, active: null, reveal: null, scrollTop: 0 };

/** Trees by working folder. They outlive the panel, so coming back finds the same folders open. */
export const useFileTrees = create<{ trees: Record<string, FileTreeState> }>(() => ({ trees: {} }));

const treeOf = (cwd: string) => useFileTrees.getState().trees[cwd] ?? FRESH;

export function patchTree(cwd: string, patch: Partial<FileTreeState>) {
  const { trees } = useFileTrees.getState();
  const kept = trees[cwd] ? trees : Object.fromEntries(Object.entries(trees).slice(-(MAX_TREES - 1)));
  useFileTrees.setState({ trees: { ...kept, [cwd]: { ...treeOf(cwd), ...patch } } });
}

let requests = 0;
const latest = new Map<string, number>();

export async function loadFolder(cwd: string, path: string) {
  const key = `${cwd}\n${path}`;
  const request = ++requests;
  latest.set(key, request);
  const settle = (change: (folder: Folder | undefined) => Folder) => {
    if (latest.get(key) !== request) return;
    latest.delete(key);
    if (!useFileTrees.getState().trees[cwd]) return;
    const { open, folders } = treeOf(cwd);
    const folder = change(folders[path]);
    patchTree(cwd, { folders: { ...folders, [path]: folder }, open: folder.entries ? pruneOpen(open, path, folder.entries) : open });
  };
  const { folders } = treeOf(cwd);
  patchTree(cwd, { folders: { ...folders, [path]: { entries: folders[path]?.entries ?? null, loading: true, failure: null } } });
  try {
    const { entries } = await client().request("fs.list", { path: joinPath(cwd, path) });
    const shown = entries.filter((entry) => entry.name !== ".git");
    settle((folder) => ({ entries: folder?.entries && sameEntries(folder.entries, shown) ? folder.entries : shown, loading: false, failure: null }));
  } catch (error) {
    const failure = { code: error instanceof RpcFailure ? error.code : null, message: errorMessage(error) };
    settle((folder) => ({ entries: folder?.entries ?? null, loading: false, failure }));
  }
}

/** Reads the folders on screen again and drops the listings of the others. */
export function refreshTree(cwd: string) {
  const { open, folders } = treeOf(cwd);
  const shown = shownFolders(open);
  patchTree(cwd, { folders: Object.fromEntries(shown.flatMap((path) => (folders[path] ? [[path, folders[path]]] : []))) });
  for (const path of shown) void loadFolder(cwd, path);
}

export function toggleFolder(cwd: string, path: string) {
  const { open } = treeOf(cwd);
  if (open[path]) {
    const { [path]: _, ...rest } = open;
    patchTree(cwd, { open: rest, active: path, reveal: null });
    return;
  }
  const next: OpenFolders = { ...open, [path]: true };
  patchTree(cwd, { open: next, active: path, reveal: null });
  for (const folder of shownFolders(next, path)) void loadFolder(cwd, folder);
}

/** Opens a folder and everything above it, and brings it into view. */
export function revealFolder(cwd: string, path: string) {
  const chain = [...ancestors(path), path];
  patchTree(cwd, {
    open: { ...treeOf(cwd).open, ...Object.fromEntries(chain.map((folder) => [folder, true as const])) },
    active: path,
    reveal: path,
  });
  for (const folder of chain) void loadFolder(cwd, folder);
}
