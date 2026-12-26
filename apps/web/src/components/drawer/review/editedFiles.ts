import { useMemo } from "react";
import type { Item } from "~/api/types";
import { useStore } from "~/state/store";
import { diffStats } from "../../chat/diffLines";
import { omittedBody } from "../../chat/subagent";
import type { DiffContent } from "./diffRows";

export interface EditedFile {
  path: string;
  additions: number;
  deletions: number;
  blocks: DiffContent[];
  /** Edits whose text the history page left out. */
  omitted: string[];
}

const EDIT_KINDS = new Set(["edit", "delete", "move"]);

type BlockStats = { path: string; block: DiffContent | null; additions: number; deletions: number };
/** Items keep their identity until they change, so diff stats are computed once per item. */
const statsCache = new WeakMap<Item, BlockStats[]>();

function blockStats(item: Extract<Item, { type: "tool_call" }>) {
  let cached = statsCache.get(item);
  if (!cached) {
    cached =
      omittedBody(item)?.files.map((file) => ({ ...file, block: null })) ??
      item.content.flatMap((block) => (block.type === "diff" ? [{ path: block.path, block, ...diffStats([block]) }] : []));
    statsCache.set(item, cached);
  }
  return cached;
}

/** Files this thread's own tool calls changed, for folders that are not Git repositories. */
export function editedFiles(items: Item[]): EditedFile[] {
  const files = new Map<string, EditedFile>();
  for (const item of items) {
    if (item.type !== "tool_call" || !EDIT_KINDS.has(item.kind) || item.status === "failed") continue;
    for (const { path, block, additions, deletions } of blockStats(item)) {
      const entry = files.get(path) ?? { path, additions: 0, deletions: 0, blocks: [], omitted: [] };
      entry.additions += additions;
      entry.deletions += deletions;
      if (block) entry.blocks.push(block);
      else if (!entry.omitted.includes(item.id)) entry.omitted.push(item.id);
      files.set(path, entry);
    }
  }
  return [...files.values()];
}

export function useEditedFiles(threadId: string) {
  const items = useStore((s) => s.open[threadId]?.items);
  return useMemo(() => editedFiles(items ?? []), [items]);
}
