import { useCallback, useEffect, useMemo, useState } from "react";
import type { ThreadSummary } from "~/api/types";
import { useT } from "~/i18n";
import { isShownAgent } from "~/lib/primaryAgent";
import { isQuickChatFolder } from "~/lib/quickChats";
import { usePrefs } from "~/state/prefs";
import { actions, useStore } from "~/state/store";
import { parentLookup, swarmOfThread, useSwarms } from "~/state/swarm";
import { errorMessage, toast } from "~/state/toast";
import { buildRows, groupThreads } from "./sidebarModel";

const WORKTREE_READS = 24;
const HOUR = 3_600_000;

function useWorktrees() {
  const projects = useStore((s) => s.projects);
  const app = useStore((s) => s.app);
  useEffect(() => {
    const candidates = projects.filter((project) => project.exists && !project.hidden && !isQuickChatFolder(project.path, projects, app)).slice(0, WORKTREE_READS);
    for (const { path } of candidates) if (!useStore.getState().worktrees[path]) void actions.refreshWorktrees(path);
  }, [projects, app]);
}

/** Everything the sidebar's list shows, from the store and what is folded open here. */
export function useSidebarRows(now: number) {
  const t = useT();
  useWorktrees();
  const threads = useStore((s) => s.threads);
  const projects = useStore((s) => s.projects);
  const worktrees = useStore((s) => s.worktrees);
  const unread = useStore((s) => s.unreadCompleted);
  const filters = useStore((s) => s.filters);
  const app = useStore((s) => s.app);
  const projectExpanded = useStore((s) => s.projectExpanded);
  const threadsLoaded = useStore((s) => s.threadsLoaded);
  const hasOlder = useStore((s) => s.threadsCursor !== null);
  const activityDays = usePrefs((s) => s.sidebarActivityDays);
  const scope = usePrefs((s) => s.sidebarScope);
  const order = usePrefs((s) => s.sidebarOrder);
  const groupsOpen = usePrefs((s) => s.sidebarGroupsOpen);
  const swarms = useSwarms((s) => s.list);
  const swarmError = useSwarms((s) => s.listError);

  const activeId = useStore((s) => (s.route.view === "thread" ? s.route.threadId : null));
  // The open thread may be an old one the list has not loaded.
  const activeThread = useStore((s) => (activeId ? (s.threads[activeId] ?? s.open[activeId]?.summary) : undefined));
  const activeCwd = activeThread && isShownAgent(activeThread.agentId) ? (activeThread.cwd ?? "") : null;
  const activeParentId = activeThread?.parent?.threadId ?? null;
  const activeSwarm = useSwarms((s) => (activeId && s.list.length > 0 ? swarmOfThread(activeId, parentLookup(threads), s) : null));

  const hour = Math.floor(now / HOUR) * HOUR;
  const otherName = t("sidebar.other");
  const groups = useMemo(
    () =>
      groupThreads({
        threads,
        projects,
        worktrees,
        app,
        unread,
        filters,
        scope,
        activityDays,
        now: hour,
        activeId,
        activeCwd,
        otherName,
      }),
    [threads, projects, worktrees, app, unread, filters, scope, activityDays, hour, activeId, activeCwd, otherName],
  );

  const [extra, setExtra] = useState<Record<string, number>>({});
  const [childrenOpen, setChildrenOpen] = useState<Record<string, boolean>>({});
  const [childrenLoading, setChildrenLoading] = useState<Record<string, boolean>>({});
  const showMore = useCallback((path: string, step: number) => {
    setExtra((current) => ({ ...current, [path]: step === 0 ? 0 : (current[path] ?? 0) + step }));
  }, []);
  const toggleChildren = useCallback((threadId: string, open: boolean) => {
    setChildrenOpen((current) => ({ ...current, [threadId]: open }));
    if (!open) return;
    setChildrenLoading((current) => ({ ...current, [threadId]: true }));
    void actions
      .fetchChildren(threadId)
      .catch((error: unknown) => toast.error(errorMessage(error)))
      .finally(() => setChildrenLoading((current) => ({ ...current, [threadId]: false })));
  }, []);

  const childrenOf = useMemo(() => {
    const map = new Map<string, ThreadSummary[]>();
    if (!Object.values(childrenOpen).includes(true)) return map;
    for (const thread of Object.values(threads)) {
      const parent = thread.parent?.threadId;
      if (!parent || !childrenOpen[parent]) continue;
      const list = map.get(parent);
      if (list) list.push(thread);
      else map.set(parent, [thread]);
    }
    for (const list of map.values()) list.sort((a, b) => b.updatedAt - a.updatedAt);
    return map;
  }, [threads, childrenOpen]);

  const quickChatsName = t("sidebar.quickChats");
  const rows = useMemo(
    () =>
      buildRows({
        groups,
        swarms,
        swarmError,
        activeSwarm,
        filters,
        scope,
        order,
        unread,
        projectExpanded,
        groupsOpen,
        extra,
        childrenOpen,
        childrenLoading,
        childrenOf,
        activeId,
        activeParentId,
        threadsLoaded,
        hasOlder,
        quickChatsName,
      }),
    [
      groups,
      swarms,
      swarmError,
      activeSwarm,
      filters,
      scope,
      order,
      unread,
      projectExpanded,
      groupsOpen,
      extra,
      childrenOpen,
      childrenLoading,
      childrenOf,
      activeId,
      activeParentId,
      threadsLoaded,
      hasOlder,
      quickChatsName,
    ],
  );
  return { rows, activeId, activeSwarm, showMore, toggleChildren };
}
