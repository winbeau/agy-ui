import { useCallback } from "react";
import { actions, drawerKey } from "~/state/store";
import { DocFrame } from "./files/DocFrame";
import { useShownThread } from "./files/docStore";
import { FileView } from "./files/FileView";

export function openArtifactTab(path: string) {
  actions.openPanel({ kind: "artifact", path });
}

/** Read-only preview of one workspace file in a tab of its own. */
export function PreviewPanel({ cwd, path, line }: { cwd: string; path: string; line?: number }) {
  const threadId = useShownThread();
  const onFolder = useCallback(() => actions.closePanelTab(drawerKey({ kind: "file", cwd, path })), [cwd, path]);
  return (
    <DocFrame kind="document" threadId={threadId} onOpenFile={actions.openPreviewDrawer} onOpenArtifact={openArtifactTab}>
      <FileView threadId={threadId} cwd={cwd} path={path} line={line} onFolder={onFolder} />
    </DocFrame>
  );
}
