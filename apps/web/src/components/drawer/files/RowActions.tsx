import { AtSignIcon, CopyIcon } from "lucide-react";
import { useT } from "~/i18n";
import { cn, copyText } from "~/lib/utils";
import { toast } from "~/state/toast";
import { mentionComposerPath } from "../../chat/Composer";
import { joinPath } from "./paths";

const BUTTON =
  "flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** Actions of a file row, for a parent with the `group/file` class. They take room only while the
 * row is hovered, or `active` in a tree that has the focus. Tooltips are native: a window of rows
 * would otherwise mount a hundred tooltip roots while scrolling. */
export function RowActions({
  threadId,
  cwd,
  path,
  folder,
  canMention,
  active,
}: {
  threadId: string;
  cwd: string;
  path: string;
  folder?: boolean;
  canMention: boolean;
  active?: boolean;
}) {
  const t = useT();
  const copyLabel = folder ? t("open.copyPath") : t("open.copyFilePath");
  return (
    <div
      className={cn("hidden shrink-0 items-center group-focus-within/file:flex group-hover/file:flex pointer-coarse:flex", active && "group-focus-within/tree:flex")}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {canMention && path ? (
        <button type="button" title={t("changes.mentionFile")} aria-label={t("changes.mentionFile")} className={BUTTON} onClick={() => mentionComposerPath(threadId, path)}>
          <AtSignIcon className="size-3.5" />
        </button>
      ) : null}
      <button
        type="button"
        title={copyLabel}
        aria-label={copyLabel}
        className={BUTTON}
        onClick={() => void copyText(joinPath(cwd, path)).then((ok) => ok && toast.success(t("common.copied")))}
      >
        <CopyIcon className="size-3.5" />
      </button>
    </div>
  );
}
