import { useCallback, useEffect, useMemo, useState } from "react";
import { client } from "~/api/client";
import type { BackgroundTask, ThreadSummary } from "~/api/types";
import { primarySessionId } from "~/lib/primaryAgent";
import { actions, useStore } from "~/state/store";
import { errorMessage, toast } from "~/state/toast";
import { useArtifactList } from "../artifacts/useArtifactList";
import { useTurnEnd } from "../files/useTurnEnd";

const POLL_MS = 5_000;

interface TaskRead {
  threadId: string;
  tasks: BackgroundTask[] | null;
  working: ReadonlySet<string>;
  error: string | null;
}

export type Background = ReturnType<typeof useBackgroundTasks>;

/** Commands and timers of the conversation, those that run first, and the subagents still at work.
 * `tasks` is null until the first answer. While any of them or the turn runs, both are read again
 * every few seconds. */
export function useBackgroundTasks(threadId: string) {
  const connected = useStore((s) => s.connection === "open");
  const supported = primarySessionId(threadId) !== null;
  const turnRunning = useStore((s) => (s.threads[threadId] ?? s.open[threadId]?.summary)?.status === "running");
  const [read, setRead] = useState<TaskRead | null>(null);
  const [attempt, setAttempt] = useState(0);
  const refresh = useCallback(() => setAttempt((n) => n + 1), []);
  useTurnEnd(threadId, refresh);

  useEffect(() => {
    if (!connected || !supported) return;
    let stale = false;
    client()
      .request("threads.backgroundTasks", { threadId })
      .then(({ tasks, workingChildren }) => {
        if (stale) return;
        setRead((current) => {
          const next: TaskRead = { threadId, tasks, working: new Set(workingChildren), error: null };
          if (current?.threadId !== threadId || !current.tasks) return next;
          if (JSON.stringify(current.tasks) === JSON.stringify(tasks)) next.tasks = current.tasks;
          if (next.working.size === current.working.size && workingChildren.every((id) => current.working.has(id))) next.working = current.working;
          return next.tasks === current.tasks && next.working === current.working && !current.error ? current : next;
        });
      })
      .catch((error: unknown) => {
        if (stale) return;
        setRead((current) => ({ ...(current?.threadId === threadId ? current : { threadId, tasks: null, working: NONE }), error: errorMessage(error) }));
      });
    return () => {
      stale = true;
    };
  }, [threadId, connected, supported, attempt]);

  const current = read?.threadId === threadId ? read : null;
  const working = current?.working ?? NONE;
  const active = turnRunning || working.size > 0 || !!current?.tasks?.some((task) => task.status === "running");
  useEffect(() => {
    if (!active || !connected || !supported) return;
    const timer = setInterval(() => !document.hidden && refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [active, connected, supported, refresh]);

  const tasks = useMemo(() => runningFirst(current?.tasks ?? null), [current?.tasks]);
  return { tasks: supported ? tasks : NO_TASKS, working, error: current?.error ?? null, refresh };
}

const NO_TASKS: BackgroundTask[] = [];

const runningFirst = (tasks: BackgroundTask[] | null) => tasks && [...tasks].sort((a, b) => Number(b.status === "running") - Number(a.status === "running"));

const NONE: ReadonlySet<string> = new Set();

/** Conversations this one started: those at work first, then the most recently active. */
export function useSubagents(threadId: string, working: ReadonlySet<string>): ThreadSummary[] {
  const threads = useStore((s) => s.threads);
  const connected = useStore((s) => s.connection === "open");
  const expected = useStore((s) => (s.threads[threadId] ?? s.open[threadId]?.summary)?.childCount ?? 0);
  useEffect(() => {
    if (connected && expected > 0) void actions.fetchChildren(threadId).catch((error: unknown) => toast.error(errorMessage(error)));
  }, [threadId, connected, expected]);
  return useMemo(
    () =>
      Object.values(threads)
        .filter((thread) => thread.parent?.threadId === threadId)
        .sort((a, b) => Number(isAtWork(b, working)) - Number(isAtWork(a, working)) || b.updatedAt - a.updatedAt),
    [threads, threadId, working],
  );
}

/** The core only knows the turns it started itself; `working` names the others. */
export const isAtWork = (thread: ThreadSummary, working: ReadonlySet<string>) => thread.status === "running" || working.has(thread.id);

/** What the thread's own conversation saved. A thread of another agent has none. */
export function useThreadArtifacts(threadId: string) {
  return useArtifactList(primarySessionId(threadId));
}
