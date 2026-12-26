import { useEffect, useRef } from "react";
import { useStore } from "~/state/store";

/** Calls back when a thread stops running, which is when its files and artifacts may have changed. */
export function useTurnEnd(threadId: string | null, onEnd: () => void) {
  const running = useStore((s) => !!threadId && (s.threads[threadId] ?? s.open[threadId]?.summary)?.status === "running");
  const before = useRef({ threadId, running });
  const callback = useRef(onEnd);
  callback.current = onEnd;
  useEffect(() => {
    const ended = before.current.threadId === threadId && before.current.running && !running;
    before.current = { threadId, running };
    if (ended) callback.current();
  }, [threadId, running]);
}
