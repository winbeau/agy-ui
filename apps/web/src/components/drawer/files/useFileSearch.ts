import { useCallback, useEffect, useState } from "react";
import { client } from "~/api/client";
import { errorMessage } from "~/state/toast";

const DEBOUNCE_MS = 100;
const NO_PATHS: string[] = [];

interface Found {
  cwd: string;
  query: string;
  paths: string[];
  error: string | null;
}

/** Files of a folder that match a query. The last answer stays while the next one is on its way;
 * `pending` tells the two apart. */
export function useFileSearch(cwd: string | null, text: string, limit: number) {
  const query = text.trim();
  const [found, setFound] = useState<Found | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!cwd || !query) {
      setFound(null);
      return;
    }
    let stale = false;
    const answer = (paths: string[], error: string | null) => {
      if (!stale) setFound({ cwd, query, paths, error });
    };
    const timer = setTimeout(() => {
      client()
        .request("fs.find", { cwd, query, limit })
        .then(({ paths }) => answer(paths, null))
        .catch((error: unknown) => answer(NO_PATHS, errorMessage(error)));
    }, DEBOUNCE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [cwd, query, limit, attempt]);

  const shown = query && found?.cwd === cwd ? found : null;
  return {
    paths: shown?.paths ?? NO_PATHS,
    error: shown?.error ?? null,
    pending: !!cwd && !!query && shown?.query !== query,
    retry: useCallback(() => setAttempt((n) => n + 1), []),
  };
}
