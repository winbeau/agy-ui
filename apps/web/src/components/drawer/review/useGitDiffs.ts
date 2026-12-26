import { useCallback, useEffect, useRef, useState } from "react";
import { client } from "~/api/client";
import type { GitDiffResult } from "~/api/types";
import { errorMessage } from "~/state/toast";
import { diffStats } from "../../chat/diffLines";
import type { DiffContent } from "./diffRows";

const MAX_CONCURRENCY = 4;

export type DiffState =
  | { status: "loading" }
  | { status: "failed"; error: string }
  | { status: "ready"; block: DiffContent | null; binary: boolean; truncated: boolean; additions: number; deletions: number };

function readyState({ path, oldText, newText, diff, binary, truncated }: GitDiffResult): DiffState {
  const empty = binary || (!diff && oldText === null && newText === null);
  const block: DiffContent | null = empty ? null : { type: "diff", path, oldText, newText, unified: diff };
  return { status: "ready", block, binary, truncated, ...diffStats(block ? [block] : []) };
}

/** Reads the diffs of a folder's changed files as they are asked for, a few at a time. */
export function useGitDiffs(cwd: string) {
  const [diffs, setDiffs] = useState<Record<string, DiffState>>({});
  const reads = useRef({ run: 0, active: 0, queue: [] as string[], asked: new Set<string>() });

  const pump = useCallback(() => {
    const state = reads.current;
    const { run } = state;
    while (state.active < MAX_CONCURRENCY && state.queue.length > 0) {
      const path = state.queue.shift()!;
      state.active += 1;
      const settle = (result: DiffState) => {
        if (state.run === run) setDiffs((current) => ({ ...current, [path]: result }));
      };
      client()
        .request("workspace.gitDiff", { cwd, path })
        .then((result) => settle(readyState(result)))
        .catch((error: unknown) => settle({ status: "failed", error: errorMessage(error) }))
        .finally(() => {
          state.active -= 1;
          pump();
        });
    }
  }, [cwd]);

  const load = useCallback(
    (paths: string[]) => {
      const { asked, queue } = reads.current;
      const fresh = paths.filter((path) => !asked.has(path));
      if (fresh.length === 0) return;
      for (const path of fresh) asked.add(path);
      queue.push(...fresh);
      pump();
    },
    [pump],
  );

  const retry = useCallback(
    (path: string) => {
      reads.current.asked.delete(path);
      setDiffs((current) => ({ ...current, [path]: { status: "loading" } }));
      load([path]);
    },
    [load],
  );

  /** Forgets what was read. Diffs of `kept` paths stay on screen until their next read replaces them. */
  const invalidate = useCallback((kept: ReadonlySet<string>) => {
    const state = reads.current;
    state.run += 1;
    state.queue = [];
    state.asked = new Set();
    setDiffs((current) => Object.fromEntries(Object.entries(current).filter(([path]) => kept.has(path))));
  }, []);

  useEffect(() => {
    const state = reads.current;
    return () => {
      state.run += 1;
      state.queue = [];
    };
  }, []);

  return { diffs, load, retry, invalidate };
}
