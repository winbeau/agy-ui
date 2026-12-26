import { useEffect } from "react";
import { create } from "zustand";
import { client } from "~/api/client";
import type { ConnectionStatus } from "~/api/protocol";
import type { SwarmSnapshot, SwarmSummary, ThreadSummary } from "~/api/types";
import { primarySessionId } from "~/lib/primaryAgent";
import { mergeMessages } from "~/lib/swarm";
import { errorMessage } from "./toast";

/** Messages read when a board opens; earlier ones load on request. */
export const BOARD_PAGE = 200;
export const BOARD_ALL = 5000;
const MAX_BOARDS = 4;
const LIST_REFRESH_MS = 20_000;

interface SwarmState {
  list: SwarmSummary[];
  listError: string | null;
  boards: Record<string, SwarmSnapshot>;
  boardErrors: Record<string, string>;
  /** Which swarm each member conversation belongs to, as far as the boards read so far tell. */
  memberOf: Record<string, string>;
}

export const useSwarms = create<SwarmState>(() => ({ list: [], listError: null, boards: {}, boardErrors: {}, memberOf: {} }));

const get = useSwarms.getState;
const set = useSwarms.setState;

let listing: Promise<void> | null = null;

export function refreshSwarms(): Promise<void> {
  listing ??= client()
    .request("swarm.list", {})
    .then(({ swarms }) => {
      if (JSON.stringify(swarms) !== JSON.stringify(get().list)) set({ list: swarms });
      if (get().listError) set({ listError: null });
    })
    .catch((error: unknown) => set({ listError: errorMessage(error) }))
    .finally(() => {
      listing = null;
    });
  return listing;
}

function keepBoard(board: SwarmSnapshot) {
  const { [board.sessionId]: _, ...others } = get().boards;
  const { [board.sessionId]: __, ...boardErrors } = get().boardErrors;
  const kept = Object.entries(others).slice(-(MAX_BOARDS - 1));
  const memberOf = { ...get().memberOf };
  for (const { conversationId } of board.members) if (conversationId) memberOf[conversationId] = board.sessionId;
  set({ boards: { ...Object.fromEntries(kept), [board.sessionId]: board }, boardErrors, memberOf });
}

export async function loadBoard(sessionId: string, limit = BOARD_PAGE) {
  try {
    const read = await client().request("swarm.get", { sessionId, afterSeq: 0, limit });
    const held = get().boards[sessionId];
    // An incremental read that overtook this one knows the newer messages.
    keepBoard(held?.exists && held.updatedAt > read.updatedAt ? { ...held, messages: mergeMessages(read.messages, held.messages) } : read);
  } catch (error) {
    set({ boardErrors: { ...get().boardErrors, [sessionId]: errorMessage(error) } });
  }
}

const syncing = new Map<string, { again: boolean }>();

/** Reads only what the board gained. A board that went back to an earlier message was replaced, so
 * it is read afresh. */
async function syncBoard(sessionId: string): Promise<void> {
  const running = syncing.get(sessionId);
  if (running) {
    running.again = true;
    return;
  }
  const state = { again: false };
  syncing.set(sessionId, state);
  try {
    do {
      state.again = false;
      const held = get().boards[sessionId];
      if (!held?.exists) {
        await loadBoard(sessionId);
        continue;
      }
      const next = await client().request("swarm.get", { sessionId, afterSeq: held.lastSeq });
      if (next.lastSeq < held.lastSeq) await loadBoard(sessionId);
      else keepBoard({ ...next, messages: mergeMessages((get().boards[sessionId] ?? held).messages, next.messages) });
    } while (state.again);
  } catch (error) {
    set({ boardErrors: { ...get().boardErrors, [sessionId]: errorMessage(error) } });
  } finally {
    syncing.delete(sessionId);
  }
}

/** The core reports a change of the board it watches. */
export function swarmUpdated({ sessionId, lastSeq, updatedAt }: { sessionId: string; lastSeq: number; updatedAt: number }) {
  if (get().list.some((swarm) => swarm.sessionId === sessionId)) {
    set({ list: get().list.map((swarm) => (swarm.sessionId === sessionId ? { ...swarm, lastSeq, updatedAt } : swarm)) });
  } else {
    void refreshSwarms();
  }
  if (get().boards[sessionId]) void syncBoard(sessionId);
}

/** The swarm a thread belongs to: the one it coordinates, or the one it or a parent works for. */
export function swarmOfThread(threadId: string, parentOf: (threadId: string) => string | undefined, { list, memberOf }: Pick<SwarmState, "list" | "memberOf"> = get()) {
  let current: string | undefined = threadId;
  for (let depth = 0; current && depth < 8; depth += 1) {
    const sessionId = primarySessionId(current);
    if (!sessionId) return null;
    if (list.some((swarm) => swarm.sessionId === sessionId)) return sessionId;
    if (memberOf[sessionId]) return memberOf[sessionId]!;
    current = parentOf(current);
  }
  return null;
}

export function parentLookup(threads: Record<string, ThreadSummary>) {
  return (threadId: string) => threads[threadId]?.parent?.threadId;
}

/** Keeps the sidebar's swarms current. Reading the list again also catches a board that changed
 * while another window had moved the core's single watcher elsewhere. */
export function useSwarmList(connection: ConnectionStatus) {
  useEffect(() => {
    if (connection !== "open") return;
    const refresh = () => {
      if (document.hidden) return;
      void refreshSwarms().then(() => {
        for (const swarm of get().list) {
          const board = get().boards[swarm.sessionId];
          if (board && board.updatedAt < swarm.updatedAt) void syncBoard(swarm.sessionId);
        }
      });
    };
    refresh();
    const timer = setInterval(refresh, LIST_REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [connection]);
}

/** Loads a board and follows it while the caller is on screen. */
export function useSwarmBoard(sessionId: string | null, connection: ConnectionStatus) {
  useEffect(() => {
    if (!sessionId || connection !== "open") return;
    void (get().boards[sessionId] ? syncBoard(sessionId) : loadBoard(sessionId));
    void client().request("swarm.watch", { sessionId }).catch(() => undefined);
    return () => {
      void client().request("swarm.watch", {}).catch(() => undefined);
    };
  }, [sessionId, connection]);
  return useSwarms((s) => (sessionId ? s.boards[sessionId] : undefined));
}
