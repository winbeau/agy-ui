import { useCallback, useLayoutEffect, useRef } from "react";
import { create } from "zustand";
import { useStore } from "~/state/store";

const MAX_KEPT = 50;

/** What the Files tab of a thread shows beside its tree. An artifact is named the way its tab is. */
export type Viewed = { kind: "file"; cwd: string; path: string } | { kind: "artifact"; path: string };

/** The Files tab starts with its sidebar open, a single document without it. */
export type FrameKind = "files" | "document";

interface DocState {
  viewed: Record<string, Viewed>;
  sidebar: Record<FrameKind, boolean>;
  artifactsOpen: boolean;
  workspaceOpen: boolean;
}

/** Panels unmount whenever another tab is on screen; this keeps what was chosen in them. */
export const useDocs = create<DocState>(() => ({
  viewed: {},
  sidebar: { files: true, document: false },
  artifactsOpen: true,
  workspaceOpen: true,
}));

export function viewInFiles(threadId: string, viewed: Viewed) {
  const { [threadId]: _, ...others } = useDocs.getState().viewed;
  useDocs.setState({ viewed: { ...Object.fromEntries(Object.entries(others).slice(-(MAX_KEPT - 1))), [threadId]: viewed } });
}

export function setSidebar(kind: FrameKind, open: boolean) {
  useDocs.setState({ sidebar: { ...useDocs.getState().sidebar, [kind]: open } });
}

/** The thread whose side panel is on screen. */
export function useShownThread() {
  return useStore((s) => (s.route.view === "thread" ? s.route.threadId : ""));
}

const scrolls = new Map<string, number>();

/** Brings a document back to where it was left once its content is there. */
export function useKeptScroll(key: string, ready: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ready && ref.current) ref.current.scrollTop = scrolls.get(key) ?? 0;
  }, [key, ready]);
  const onScroll = useCallback(
    (event: React.UIEvent<HTMLDivElement>) => {
      if (!ready || event.target !== event.currentTarget) return;
      scrolls.delete(key);
      scrolls.set(key, event.currentTarget.scrollTop);
      if (scrolls.size > MAX_KEPT) scrolls.delete(scrolls.keys().next().value!);
    },
    [key, ready],
  );
  return { ref, onScroll };
}
