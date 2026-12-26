import { useMemo } from "react";
import { client } from "~/api/client";
import type { ThreadSummary } from "~/api/types";
import { basename } from "~/lib/format";
import { PRIMARY_AGENT } from "~/lib/primaryAgent";
import { useStore } from "~/state/store";

const MAX_FOLDERS = 5;
const MAX_CONVERSATIONS = 6;

/** Folders on the way to the files found, best match first. */
export function folderHits(paths: readonly string[], query: string): string[] {
  const words = query.toLowerCase().replace(/\/+$/, "");
  const found = new Map<string, number>();
  for (const path of paths) {
    const segments = path.split("/").slice(0, -1);
    for (let depth = 1; depth <= segments.length; depth += 1) {
      const folder = segments.slice(0, depth).join("/");
      const target = words.includes("/") ? folder.toLowerCase() : segments[depth - 1]!.toLowerCase();
      if (target.includes(words)) found.set(folder, depth);
    }
  }
  return [...found].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).slice(0, MAX_FOLDERS).map(([folder]) => folder);
}

export interface ConversationHit {
  id: string;
  nativeId: string;
  title: string;
  project: string;
}

export function conversationHits(threads: readonly ThreadSummary[], query: string, current: string): ConversationHit[] {
  const words = query.toLowerCase();
  if (!words) return [];
  return threads
    .filter((thread) => thread.agentId === PRIMARY_AGENT && !thread.parent && thread.id !== current && thread.title.toLowerCase().includes(words))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_CONVERSATIONS)
    .map((thread) => ({ id: thread.id, nativeId: thread.nativeId, title: thread.title, project: basename(thread.cwd) }));
}

const NONE: ConversationHit[] = [];

/** Earlier conversations of the primary agent that match an `@` query. `query` is null while no mention is typed. */
export function useConversationHits(query: string | null, draftKey: string, agentId: string | null): ConversationHit[] {
  const threads = useStore((s) => (query === null ? null : s.threads));
  return useMemo(
    () => (threads && query && agentId === PRIMARY_AGENT ? conversationHits(Object.values(threads), query, draftKey) : NONE),
    [threads, query, draftKey, agentId],
  );
}

/** The transcript Antigravity keeps of a conversation, or null when it has none. */
export async function transcriptPath({ nativeId }: ConversationHit): Promise<string | null> {
  const home = useStore.getState().app?.homeDir;
  if (!home) return null;
  const folder = `${home}/.gemini/antigravity-cli/brain/${nativeId}/.system_generated/logs`;
  const listing = await client().request("fs.list", { path: folder }).catch(() => null);
  return listing?.entries.find((entry) => !entry.isDir && entry.name === "transcript.jsonl")?.path ?? null;
}
