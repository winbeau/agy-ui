import { AtSignIcon, CodeIcon, FolderOpenIcon, LinkIcon } from "lucide-react";
import { useT } from "~/i18n";
import { relativeToCwd } from "~/lib/format";
import { copyText } from "~/lib/utils";
import { actions, useIsLocalDesktop, useStore } from "~/state/store";
import { toast } from "~/state/toast";
import { mentionComposerPath } from "../../chat/Composer";
import { MenuItem } from "../../ui/overlay";

const EXECUTABLE = /\.(?:exe|msi|dll|dmg|appimage|so|dylib|pkg|deb|rpm|iso)$/i;

/** What a document's menu offers for the file behind it. */
export function DocFileItems({ threadId, cwd, path, fullPath, line }: { threadId: string; cwd: string; path: string; fullPath: string; line?: number }) {
  const t = useT();
  const local = useIsLocalDesktop();
  const summary = useStore((s) => s.threads[threadId] ?? s.open[threadId]?.summary);
  const threadCwd = summary?.cwd ?? null;
  return (
    <>
      <MenuItem onClick={() => void copyText(fullPath).then((ok) => ok && toast.success(t("common.copied")))}>
        <LinkIcon />
        {t("open.copyFilePath")}
      </MenuItem>
      {local && !EXECUTABLE.test(path) ? (
        <MenuItem onClick={() => void actions.openExternal(cwd, "editor", path, line)}>
          <CodeIcon />
          {t("open.editor")}
        </MenuItem>
      ) : null}
      {local ? (
        <MenuItem onClick={() => void actions.openExternal(cwd, "folder", path)}>
          <FolderOpenIcon />
          {t("open.reveal")}
        </MenuItem>
      ) : null}
      {summary?.resumable ? (
        <MenuItem onClick={() => mentionComposerPath(threadId, cwd === threadCwd ? path : relativeToCwd(fullPath, threadCwd))}>
          <AtSignIcon />
          {t("changes.mentionFile")}
        </MenuItem>
      ) : null}
    </>
  );
}
