import { ScrollTextIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useT } from "~/i18n";
import { formatShortcut, matchesShortcut } from "~/lib/keyboard";
import { overlayOpen } from "~/lib/utils";
import { actions, type RightDrawer } from "~/state/store";
import { ArtifactView } from "./artifacts/ArtifactView";
import { RawLogPanel } from "../RawLogPanel";
import { Button } from "../ui/button";
import { MenuItem } from "../ui/overlay";
import { DocBody, DocFrame, DocToolbar } from "./files/DocFrame";
import { setSidebar, useDocs, viewInFiles } from "./files/docStore";
import { FileView } from "./files/FileView";

const FILTER_SHORTCUT = "mod+p";

/** The working folder with a viewer beside it, or the raw log of the agent's process. */
export function FilesPanel({ threadId, drawer }: { threadId: string; drawer: Extract<RightDrawer, { kind: "files" }> }) {
  if (drawer.view === "raw") return <RawLogPanel threadId={threadId} onBack={() => actions.openPanel({ kind: "files", view: "tree" })} />;
  return <FilesTab threadId={threadId} />;
}

function FilesTab({ threadId }: { threadId: string }) {
  const t = useT();
  const viewed = useDocs((s) => s.viewed[threadId]);
  const [filterFocus, setFilterFocus] = useState(0);
  const focusFilter = useCallback(() => {
    setSidebar("files", true);
    useDocs.setState({ workspaceOpen: true });
    setFilterFocus((n) => n + 1);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !matchesShortcut(event, FILTER_SHORTCUT) || overlayOpen()) return;
      event.preventDefault();
      focusFilter();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusFilter]);

  const onOpenFile = useCallback((cwd: string, path: string) => viewInFiles(threadId, { kind: "file", cwd, path }), [threadId]);
  const onOpenArtifact = useCallback((path: string) => viewInFiles(threadId, { kind: "artifact", path }), [threadId]);
  const rawLog = (
    <MenuItem onClick={actions.openRawDrawer}>
      <ScrollTextIcon />
      {t("thread.rawLog")}
    </MenuItem>
  );
  return (
    <DocFrame kind="files" threadId={threadId} filterFocus={filterFocus} onOpenFile={onOpenFile} onOpenArtifact={onOpenArtifact}>
      {viewed?.kind === "file" ? (
        <FileView key={`${viewed.cwd}\n${viewed.path}`} threadId={threadId} cwd={viewed.cwd} path={viewed.path} menu={rawLog} />
      ) : viewed?.kind === "artifact" ? (
        <ArtifactView key={viewed.path} threadId={threadId} path={viewed.path} menu={rawLog} />
      ) : (
        <>
          <DocToolbar title="" menu={rawLog} />
          <DocBody className="flex items-center justify-center p-4">
            <Button variant="outline" size="sm" className="rounded-full px-3" onClick={focusFilter}>
              {t("panel.openFile")}
              <span className="text-xs text-muted-foreground">{formatShortcut(FILTER_SHORTCUT)}</span>
            </Button>
          </DocBody>
        </>
      )}
    </DocFrame>
  );
}
