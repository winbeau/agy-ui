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
  error: string | null;
}

/** Commands and timers the agent left running, newest first. `tasks` is null until the first
 * answer. While one of them or the turn runs, the list is read again every few seconds. */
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
      .then(({ tasks }) => {
        if (stale) return;
        setRead((current) => {
          if (current?.threadId !== threadId || !current.tasks) return { threadId, tasks, error: null };
          const same = JSON.stringify(current.tasks) === JSON.stringify(tasks);
          return same && !current.error ? current : { threadId, tasks: same ? current.tasks : tasks, error: null };
        });
      })
      .catch((error: unknown) => {
        if (stale) return;
        setRead((current) => ({ threadId, tasks: current?.threadId === threadId ? current.tasks : null, error: errorMessage(error) }));
      });
    return () => {
      stale = true;
    };
  }, [threadId, connected, supported, attempt]);

  const current = read?.threadId === threadId ? read : null;
  const active = turnRunning || !!current?.tasks?.some((task) => task.status === "running");
  useEffect(() => {
    if (!active || !connected || !supported) return;
    const timer = setInterval(() => !document.hidden && refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [active, connected, supported, refresh]);

  return { tasks: supported ? (current?.tasks ?? null) : NO_TASKS, error: current?.error ?? null, refresh };
}

const NO_TASKS: BackgroundTask[] = [];

/** Conversations this one started, the most recently active first. */
export function useSubagents(threadId: string): ThreadSummary[] {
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
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [threads, threadId],
  );
}

/** What the thread's own conversation saved. A thread of another agent has none. */
export function useThreadArtifacts(threadId: string) {
  return useArtifactList(primarySessionId(threadId));
}
