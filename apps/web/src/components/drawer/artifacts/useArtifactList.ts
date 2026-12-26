import { useCallback, useEffect } from "react";
import { create } from "zustand";
import { client } from "~/api/client";
import type { SwarmArtifact } from "~/api/types";
import { primarySessionId, primaryThreadId } from "~/lib/primaryAgent";
import { useStore } from "~/state/store";
import { parentLookup, swarmOfThread, useSwarms } from "~/state/swarm";
import { errorMessage } from "~/state/toast";
import { useTurnEnd } from "../files/useTurnEnd";

const MAX_LISTS = 8;

interface Read {
  artifacts: SwarmArtifact[] | null;
  error: string | null;
  loading: boolean;
}

export interface ArtifactList extends Read {
  refresh: () => void;
}

const UNREAD: Read = { artifacts: null, error: null, loading: false };
const NONE: Read = { artifacts: [], error: null, loading: false };

/** Lists by conversation. Every panel that shows one shares it, and a tab that comes back starts
 * from the last known list. */
export const useArtifactLists = create<{ lists: Record<string, Read> }>(() => ({ lists: {} }));

function patchList(sessionId: string, patch: Partial<Read>) {
  const { [sessionId]: held = UNREAD, ...others } = useArtifactLists.getState().lists;
  const kept = Object.fromEntries(Object.entries(others).slice(-(MAX_LISTS - 1)));
  useArtifactLists.setState({ lists: { ...kept, [sessionId]: { ...held, ...patch } } });
}

let requests = 0;
const latest = new Map<string, number>();

export async function loadArtifacts(sessionId: string) {
  const request = ++requests;
  latest.set(sessionId, request);
  patchList(sessionId, { loading: true });
  const settle = (patch: Partial<Read>) => {
    if (latest.get(sessionId) !== request) return;
    latest.delete(sessionId);
    patchList(sessionId, { ...patch, loading: false });
  };
  try {
    const { artifacts } = await client().request("swarm.get", { sessionId, afterSeq: 0, limit: 1 });
    const held = useArtifactLists.getState().lists[sessionId]?.artifacts;
    settle({ artifacts: held && JSON.stringify(held) === JSON.stringify(artifacts) ? held : artifacts, error: null });
  } catch (error) {
    settle({ error: errorMessage(error) });
  }
}

/** The files a conversation has saved, read again when its turn ends. */
export function useArtifactList(sessionId: string | null): ArtifactList {
  const connected = useStore((s) => s.connection === "open");
  const read = useArtifactLists((s) => (sessionId ? (s.lists[sessionId] ?? UNREAD) : NONE));
  const refresh = useCallback(() => {
    if (sessionId) void loadArtifacts(sessionId);
  }, [sessionId]);
  useTurnEnd(sessionId && primaryThreadId(sessionId), refresh);
  useEffect(() => {
    if (sessionId && connected && !latest.has(sessionId)) void loadArtifacts(sessionId);
  }, [sessionId, connected]);
  return { ...read, refresh };
}

function useSessionTitle(sessionId: string | null) {
  const title = useStore((s) => {
    if (!sessionId) return undefined;
    const threadId = primaryThreadId(sessionId);
    return (s.threads[threadId] ?? s.open[threadId]?.summary)?.title;
  });
  const swarm = useSwarms((s) => s.list.find((entry) => entry.sessionId === sessionId)?.title);
  return title ?? swarm ?? sessionId ?? "";
}

export interface ArtifactSource extends ArtifactList {
  sessionId: string;
  title: string;
}

/** Where a thread's artifacts come from: its own conversation and, when it works in a swarm, the
 * coordinator's. Empty for a thread of another agent. */
export function useArtifactSources(threadId: string): ArtifactSource[] {
  const own = primarySessionId(threadId);
  const list = useSwarms((s) => s.list);
  const memberOf = useSwarms((s) => s.memberOf);
  const swarm = useStore((s) => swarmOfThread(threadId, parentLookup(s.threads), { list, memberOf }));
  const coordinator = own && swarm !== own ? swarm : null;
  const ownList = useArtifactList(own);
  const sharedList = useArtifactList(coordinator);
  const ownTitle = useSessionTitle(own);
  const sharedTitle = useSessionTitle(coordinator);
  if (!own) return [];
  const sources = [{ sessionId: own, title: ownTitle, ...ownList }];
  if (coordinator) sources.push({ sessionId: coordinator, title: sharedTitle, ...sharedList });
  return sources;
}
