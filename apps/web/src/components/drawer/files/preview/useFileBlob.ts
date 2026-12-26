import { useEffect, useState } from "react";
import { fetchWorkspaceFile } from "~/api/client";
import { errorMessage } from "~/state/toast";

interface FileBlob {
  blob: Blob | null;
  error: string | null;
}

const LOADING: FileBlob = { blob: null, error: null };

/** The bytes of a workspace file. A new `version` reads it again and keeps the earlier bytes until then. */
export function useFileBlob(cwd: string, path: string, version: number, wanted = true) {
  const [state, setState] = useState(LOADING);
  useEffect(() => {
    if (!wanted) return;
    const controller = new AbortController();
    fetchWorkspaceFile(cwd, path, controller.signal).then(
      (blob) => !controller.signal.aborted && setState({ blob, error: null }),
      (error: unknown) => !controller.signal.aborted && setState({ blob: null, error: errorMessage(error) }),
    );
    return () => controller.abort();
  }, [cwd, path, version, wanted]);
  return wanted ? state : LOADING;
}

export function useObjectUrl(blob: Blob | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const created = URL.createObjectURL(blob);
    setUrl(created);
    return () => URL.revokeObjectURL(created);
  }, [blob]);
  return url;
}
