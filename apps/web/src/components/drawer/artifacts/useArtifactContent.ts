import { useCallback, useEffect, useState } from "react";
import { client } from "~/api/client";
import type { SwarmArtifact, SwarmArtifactResult } from "~/api/types";
import { errorMessage } from "~/state/toast";
import { ContentCache, contentKey } from "./contentCache";

/** Shared by the gallery and the document tabs, so that going back and forth reads a file once. */
const cache = new ContentCache();

/** A file without a known version is read every time. */
export function readArtifact(sessionId: string, { relPath, updatedAt }: Pick<SwarmArtifact, "relPath" | "updatedAt">) {
  const load = () => client().request("swarm.readArtifact", { sessionId, relPath });
  return updatedAt ? cache.read(contentKey(sessionId, relPath, updatedAt), load) : load();
}

/** The contents of one artifact. After a change the earlier version stays until the new one is
 * here. `delay` keeps thumbnails that only fly by from being read. */
export function useArtifactContent(sessionId: string, relPath: string, updatedAt: number, wanted = true, delay = 0) {
  const file = `${sessionId}\n${relPath}`;
  const [state, setState] = useState<{ file: string; result: SwarmArtifactResult | null; error: string | null } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!wanted) {
      setState(null);
      return;
    }
    let stale = false;
    const load = () =>
      readArtifact(sessionId, { relPath, updatedAt }).then(
        (result) => !stale && setState({ file, result, error: null }),
        (error: unknown) => !stale && setState({ file, result: null, error: errorMessage(error) }),
      );
    if (delay === 0 || cache.has(contentKey(sessionId, relPath, updatedAt))) {
      void load();
      return () => {
        stale = true;
      };
    }
    const timer = setTimeout(load, delay);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [file, sessionId, relPath, updatedAt, wanted, delay, attempt]);

  const retry = useCallback(() => {
    setState(null);
    setAttempt((n) => n + 1);
  }, []);
  const shown = state?.file === file ? state : null;
  return { result: shown?.result ?? null, error: shown?.error ?? null, retry };
}
