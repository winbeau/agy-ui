import { CopyIcon, FileCode2Icon } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { client } from "~/api/client";
import type { WorkspaceFileResult } from "~/api/types";
import { useT } from "~/i18n";
import { basename } from "~/lib/format";
import { copyText } from "~/lib/utils";
import { actions, useIsLocalDesktop, useStore } from "~/state/store";
import { errorMessage, toast } from "~/state/toast";
import { ThreadCwdContext } from "../../chat/threadContext";
import { MenuCheckboxItem, MenuItem } from "../../ui/overlay";
import { DocFileItems } from "./DocFileItems";
import { DocBody, DocToolbar } from "./DocFrame";
import { useKeptScroll } from "./docStore";
import { PanelNotice, PanelSkeleton } from "./PanelNotice";
import { BinaryFile, PdfView } from "./preview/BinaryViews";
import { ImageView } from "./preview/ImageView";
import { binaryView, textView } from "./preview/kinds";
import { fillsArea, TextContent, useWholeText } from "./preview/TextView";
import { useTurnEnd } from "./useTurnEnd";

interface FileRead {
  result: WorkspaceFileResult | null;
  error: string | null;
  loading: boolean;
}

/** Reads a workspace file, again on `refresh`; what was read stays until the new answer. */
function useWorkspaceFile(cwd: string, path: string) {
  const [state, setState] = useState<FileRead>({ result: null, error: null, loading: true });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let stale = false;
    setState((current) => ({ ...current, loading: true }));
    client()
      .request("workspace.readFile", { cwd, path })
      .then(
        (result) => !stale && setState({ result, error: null, loading: false }),
        (error: unknown) => !stale && setState({ result: null, error: errorMessage(error), loading: false }),
      );
    return () => {
      stale = true;
    };
  }, [cwd, path, version]);
  return { ...state, version, refresh: useCallback(() => setVersion((n) => n + 1), []) };
}

/** Toolbar and contents of one workspace file, for a `DocFrame`. */
export function FileView({
  threadId,
  cwd,
  path,
  line,
  menu,
  onFolder,
}: {
  threadId: string;
  cwd: string;
  path: string;
  line?: number;
  menu?: React.ReactNode;
  /** The path turned out to be a folder, which the desktop shows in its file manager. */
  onFolder?: () => void;
}) {
  const t = useT();
  const local = useIsLocalDesktop();
  const threadCwd = useStore((s) => (s.threads[threadId] ?? s.open[threadId]?.summary)?.cwd ?? null);
  const { result, error, loading, version, refresh } = useWorkspaceFile(cwd, path);
  const [source, setSource] = useState(!!line);
  useTurnEnd(threadId, refresh);
  useEffect(() => {
    if (line) setSource(true);
  }, [line]);

  const name = basename(path) || path;
  const content = result?.content;
  const folder = content?.kind === "directory";
  useEffect(() => {
    if (!folder || !local || !onFolder) return;
    void actions.openExternal(cwd, "folder", path);
    onFolder();
  }, [folder, local, cwd, path, onFolder]);

  const rendered = content?.kind === "text" ? textView(path, content.language) : null;
  const view = source ? null : rendered;
  const cut = content?.kind === "text" && content.truncated;
  const whole = useWholeText(cwd, path, version, cut && (view === "table" || view === "html" || view === "notebook"));
  const file = useMemo(() => {
    if (content?.kind !== "text") return null;
    const language = content.language ?? path.split(".").at(-1);
    return whole.text === null
      ? { name, text: content.text, language, truncated: content.truncated }
      : { name, text: whole.text, language, truncated: false };
  }, [content, whole.text, name, path]);

  const fullPath = result?.resolvedPath ?? path;
  const fills = content?.kind === "document" || content?.kind === "pdf" || (content?.kind === "text" && fillsArea(view));
  const scroll = useKeptScroll(`${cwd}\n${path}\n${source}`, !!content && !fills && !line);

  const copied = (ok: boolean) => ok && toast.success(t("common.copied"));
  return (
    <>
      <DocToolbar
        title={name}
        tooltip={fullPath}
        busy={loading}
        onRefresh={refresh}
        menu={
          <>
            {file ? (
              <MenuItem onClick={() => void copyText(file.text).then(copied)}>
                <CopyIcon />
                {t("common.copy")}
              </MenuItem>
            ) : null}
            <DocFileItems threadId={threadId} cwd={cwd} path={path} fullPath={fullPath} line={line} />
            {rendered ? (
              <MenuCheckboxItem checked={!source} onCheckedChange={(checked) => setSource(!checked)}>
                <FileCode2Icon />
                {t("preview.rendered")}
              </MenuCheckboxItem>
            ) : null}
            {menu}
          </>
        }
      />
      <DocBody ref={scroll.ref} onScroll={scroll.onScroll} fill={fills}>
        <ThreadCwdContext value={threadCwd}>
          {error ? (
            <PanelNotice title={t("preview.loadFailed")} detail={error} onRetry={refresh} />
          ) : !content || whole.pending ? (
            <PanelSkeleton />
          ) : file ? (
            <TextContent file={file} view={view} line={line} />
          ) : (
            <Bytes content={content} cwd={cwd} path={path} name={name} version={version} onRetry={refresh} />
          )}
        </ThreadCwdContext>
      </DocBody>
    </>
  );
}

function Bytes({ content, ...file }: { content: WorkspaceFileResult["content"]; cwd: string; path: string; name: string; version: number; onRetry: () => void }) {
  const t = useT();
  switch (content.kind) {
    case "image":
      return <ImageView src={`data:${content.mimeType};base64,${content.base64}`} name={file.name} />;
    case "pdf":
      return <PdfView {...file} />;
    case "document": {
      const view = binaryView(file.path, content.format, content.mime);
      return view ? <BinaryFile view={view} {...file} /> : <PanelNotice title={t("preview.unsupported")} detail={content.mime} />;
    }
    case "directory":
      return <PanelNotice title={t("preview.folder")} />;
    case "unsupported":
      return <PanelNotice title={content.reason} />;
    case "text":
      return null;
  }
}
