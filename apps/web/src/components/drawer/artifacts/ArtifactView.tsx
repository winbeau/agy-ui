import { CopyIcon, FileCode2Icon } from "lucide-react";
import { useMemo, useState } from "react";
import { useT } from "~/i18n";
import { docTitle } from "~/lib/docTitle";
import { copyText } from "~/lib/utils";
import { useStore } from "~/state/store";
import { toast } from "~/state/toast";
import { ThreadCwdContext } from "../../chat/threadContext";
import { MenuCheckboxItem, MenuItem } from "../../ui/overlay";
import { DocFileItems } from "../files/DocFileItems";
import { DocBody, DocToolbar } from "../files/DocFrame";
import { useKeptScroll } from "../files/docStore";
import { PanelNotice, PanelSkeleton } from "../files/PanelNotice";
import { ImageView } from "../files/preview/ImageView";
import { TextContent } from "../files/preview/TextView";
import { artifactKind, clip, findArtifact, imageSrc, MAX_ARTIFACT_BYTES } from "./artifactModel";
import { useArtifactContent } from "./useArtifactContent";
import { useArtifactSources } from "./useArtifactList";

/** Toolbar and contents of one artifact, for a `DocFrame`. `path` names it as its tab does. */
export function ArtifactView({ threadId, path, menu }: { threadId: string; path: string; menu?: React.ReactNode }) {
  const t = useT();
  const cwd = useStore((s) => (s.threads[threadId] ?? s.open[threadId]?.summary)?.cwd ?? null);
  const sources = useArtifactSources(threadId);
  const { sessionId, artifact } = findArtifact(path, sources);
  const { name, relPath, path: filePath, updatedAt, sizeBytes } = artifact;
  const listed = updatedAt > 0 || sources.every(({ artifacts, error }) => artifacts !== null || error !== null);
  const tooLarge = sizeBytes > MAX_ARTIFACT_BYTES;
  const { result, error, retry } = useArtifactContent(sessionId, relPath, updatedAt, listed && !tooLarge);
  const [source, setSource] = useState(false);

  const kind = artifactKind(artifact);
  const text = result?.text ?? null;
  const file = useMemo(() => {
    if (text === null) return null;
    const shown = clip(text);
    return kind === "data"
      ? { name, text: source ? shown.text : text, language: "json", truncated: source && shown.truncated }
      : { name, language: kind === "image" ? "xml" : "markdown", ...shown };
  }, [text, kind, name, source]);
  const image = kind === "image" && result && !source ? imageSrc(result) : null;
  const scroll = useKeptScroll(`${sessionId}\n${relPath}\n${source}`, !!result);

  return (
    <>
      <DocToolbar
        title={docTitle(name)}
        tooltip={relPath}
        busy={sources.some(({ loading }) => loading)}
        onRefresh={() => {
          for (const { refresh } of sources) refresh();
          if (error) retry();
        }}
        menu={
          text !== null || filePath || menu ? (
            <>
              {text !== null ? (
                <>
                  <MenuItem onClick={() => void copyText(text).then((ok) => ok && toast.success(t("common.copied")))}>
                    <CopyIcon />
                    {t("common.copy")}
                  </MenuItem>
                  <MenuCheckboxItem checked={!source} onCheckedChange={(checked) => setSource(!checked)}>
                    <FileCode2Icon />
                    {t("preview.rendered")}
                  </MenuCheckboxItem>
                </>
              ) : null}
              {filePath ? <DocFileItems threadId={threadId} cwd={filePath.slice(0, -name.length - 1)} path={name} fullPath={filePath} /> : null}
              {menu}
            </>
          ) : null
        }
      />
      <DocBody ref={scroll.ref} onScroll={scroll.onScroll}>
        <ThreadCwdContext value={cwd}>
          {tooLarge ? (
            <PanelNotice title={t("artifacts.tooLarge")} />
          ) : error ? (
            <PanelNotice title={t("preview.loadFailed")} detail={error} onRetry={retry} />
          ) : !result ? (
            <PanelSkeleton />
          ) : image ? (
            <ImageView src={image} name={name} />
          ) : file ? (
            <TextContent file={file} view={source ? null : kind === "data" ? "json" : "markdown"} />
          ) : (
            <PanelNotice title={t("preview.loadFailed")} detail={result.mime} />
          )}
        </ThreadCwdContext>
      </DocBody>
    </>
  );
}
