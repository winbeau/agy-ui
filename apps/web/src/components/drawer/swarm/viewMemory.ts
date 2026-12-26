import { useCallback, useState } from "react";
import { type BoardFilter, NO_FILTER } from "~/lib/swarm";

export const SWARM_TABS = ["overview", "board", "members", "graph"] as const;
export type SwarmTab = (typeof SWARM_TABS)[number];

/** Where a reader who is not at the newest message left off. */
export interface ReadingPlace {
  /** The message at the top of the view and its distance from the top edge. */
  anchor: { seq: number; offset: number };
  /** The newest message they had when they left the bottom. */
  seen: number;
}

interface SwarmViewMemory {
  tab: SwarmTab;
  filter: BoardFilter;
  filtersOpen: boolean;
  follow: boolean;
  place: ReadingPlace | null;
  /** Threads of the overview the reader opened or closed. */
  threads: Record<string, boolean>;
  graph: "hive" | "mentions";
  speed: number;
}

const views = new Map<string, SwarmViewMemory>();

/** What the reader chose for a swarm. The panel unmounts whenever another tab is on screen, so this
 * outlives it for as long as the window does. */
export function viewOf(sessionId: string) {
  let view = views.get(sessionId);
  if (!view) {
    view = { tab: "overview", filter: NO_FILTER, filtersOpen: false, follow: true, place: null, threads: {}, graph: "hive", speed: 1 };
    views.set(sessionId, view);
  }
  return view;
}

/** State that `viewOf` remembers. */
export function useViewState<K extends keyof SwarmViewMemory>(sessionId: string, key: K) {
  const [value, setValue] = useState(() => viewOf(sessionId)[key]);
  const change = useCallback(
    (next: SwarmViewMemory[K]) => {
      viewOf(sessionId)[key] = next;
      setValue(next);
    },
    [sessionId, key],
  );
  return [value, change] as const;
}
