import { AtSignIcon, ChevronRightIcon, CodeIcon, CopyIcon } from "lucide-react";
import { type ReactNode, memo } from "react";
import { useT } from "~/i18n";
import { cn, copyText } from "~/lib/utils";
import { actions, useIsLocalDesktop } from "~/state/store";
import { toast } from "~/state/toast";
import { ToolBodyLoader } from "../../chat/toolBody";
import { Button } from "../../ui/button";
import { ContextMenu, MenuItem } from "../../ui/overlay";
import { Spinner } from "../../ui/primitives";
import { DiffView, ROW_PX } from "./DiffView";
import { FileMark } from "./FileMark";
import { type DiffContent, type DiffShape, diffRows, knowsLines } from "./diffRows";
import type { EditedFile } from "./editedFiles";
import type { DiffState } from "./useGitDiffs";

export interface ReviewFile {
  key: string;
  /** As Git or the agent names it: what opens, copies and mentions the file. */
  path: string;
  name: string;
  folder: string;
  deleted: boolean;
  additions: number | null;
  deletions: number | null;
}

export function Counts({ additions, deletions }: { additions: number | null; deletions: number | null }) {
  if (additions === null && deletions === null) return null;
  return (
    <span className="shrink-0 text-xs tabular-nums">
      <span className="text-diff-addition-foreground">+{additions ?? 0}</span> <span className="text-diff-deletion-foreground">−{deletions ?? 0}</span>
    </span>
  );
}

/** Mark, name and folder. A long folder loses its beginning, which its neighbours share anyway. */
export function FileName({ file }: { file: ReviewFile }) {
  return (
    <>
      <FileMark path={file.path} />
      <span className={cn("max-w-[75%] shrink-0 truncate font-medium text-foreground", file.deleted && "line-through decoration-muted-foreground")}>{file.name}</span>
      {file.folder ? (
        <span className="min-w-0 truncate text-start text-xs text-muted-foreground [direction:rtl]">
          <bdi>{file.folder}</bdi>
        </span>
      ) : null}
    </>
  );
}

function Diff({ block, shape, numbers }: { block: DiffContent; shape: DiffShape; numbers: boolean }) {
  const t = useT();
  const rows = diffRows(block, shape);
  if (rows.length === 0) return <Note>{t("changes.noText")}</Note>;
  return <DiffView rows={rows} path={block.path} numbers={numbers} />;
}

function Note({ children }: { children: ReactNode }) {
  return <p className="px-3 py-2 text-xs text-muted-foreground">{children}</p>;
}

function GitBody({ state, height, shape, onRetry }: { state: DiffState | undefined; height: number; shape: DiffShape; onRetry: () => void }) {
  const t = useT();
  if (!state || state.status === "loading") {
    return (
      <div style={{ height }} className="flex justify-center pt-3">
        {state ? <Spinner className="size-3.5 text-muted-foreground" /> : null}
      </div>
    );
  }
  if (state.status === "failed") {
    return (
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs text-error-foreground">
        <span className="min-w-0 wrap-anywhere">{state.error}</span>
        <Button size="xs" variant="outline" onClick={onRetry}>
          {t("common.retry")}
        </Button>
      </div>
    );
  }
  if (!state.block) return <Note>{t(state.binary ? "changes.binary" : "changes.noText")}</Note>;
  return (
    <>
      <Diff block={state.block} shape={shape} numbers />
      {state.truncated ? <Note>{t("changes.truncated")}</Note> : null}
    </>
  );
}

function EditedBody({ file, threadId, shape }: { file: EditedFile; threadId: string; shape: DiffShape }) {
  return (
    <>
      {file.omitted.length > 0 ? (
        <div className="flex justify-center px-3 py-2">
          <ToolBodyLoader threadId={threadId} itemIds={file.omitted} />
        </div>
      ) : null}
      {file.blocks.map((block, index) => (
        <div key={index} className={cn(index > 0 && "border-t")}>
          <Diff block={block} shape={shape} numbers={knowsLines(block)} />
        </div>
      ))}
    </>
  );
}

const HEADER_PX = 36;

/** Before a diff is read, its counts say roughly how much room it will take. */
function expectedHeight({ additions, deletions }: ReviewFile) {
  return Math.min(480, ((additions ?? 0) + (deletions ?? 0) + 4) * ROW_PX);
}

export const FileSection = memo(function FileSection({
  file,
  threadId,
  openCwd,
  open,
  near,
  state,
  edits,
  split,
  hideWhitespace,
  onToggle,
  onRetry,
  onMention,
}: {
  file: ReviewFile;
  threadId: string;
  openCwd: string;
  open: boolean;
  /** Has come near the viewport, so its diff is worth reading and drawing. */
  near: boolean;
  state?: DiffState;
  /** The thread's own edits, where Git has nothing to say about the file. */
  edits?: EditedFile;
  split: boolean;
  hideWhitespace: boolean;
  onToggle: (file: ReviewFile) => void;
  onRetry: (path: string) => void;
  onMention?: (file: ReviewFile) => void;
}) {
  const t = useT();
  const local = useIsLocalDesktop();
  const height = expectedHeight(file);
  // Git counts nothing for a file it does not track yet; its diff does.
  const counts = file.additions === null && state?.status === "ready" && state.block ? state : file;
  const shape = { split, hideWhitespace };
  const toggle = () => onToggle(file);
  return (
    <section
      data-review-file={file.key}
      data-item-id={file.key}
      className="[content-visibility:auto]"
      style={{ containIntrinsicHeight: `auto ${HEADER_PX + (open ? height : 0)}px` }}
    >
      <ContextMenu
        content={() => (
          <>
            {onMention ? (
              <MenuItem onClick={() => onMention(file)}>
                <AtSignIcon />
                {t("changes.mentionFile")}
              </MenuItem>
            ) : null}
            <MenuItem onClick={() => void copyText(file.path).then((ok) => ok && toast.success(t("common.copied")))}>
              <CopyIcon />
              {t("open.copyFilePath")}
            </MenuItem>
            {local && !file.deleted ? (
              <MenuItem onClick={() => void actions.openExternal(openCwd, "editor", file.path)}>
                <CodeIcon />
                {t("open.editor")}
              </MenuItem>
            ) : null}
          </>
        )}
      >
        <div
          role="button"
          tabIndex={0}
          aria-expanded={open}
          title={file.path}
          onClick={toggle}
          onKeyDown={(event) => {
            if (event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
            event.preventDefault();
            toggle();
          }}
          className="sticky top-0 z-10 flex h-9 cursor-pointer select-none items-center gap-1.5 border-b bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <FileName file={file} />
          <span className="ms-auto ps-2">
            <Counts {...counts} />
          </span>
          <ChevronRightIcon
            aria-hidden
            className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90")}
          />
        </div>
      </ContextMenu>
      {open ? (
        <div className="border-b">
          {!near ? (
            <div style={{ height }} />
          ) : edits ? (
            <EditedBody file={edits} threadId={threadId} shape={shape} />
          ) : (
            <GitBody state={state} height={height} shape={shape} onRetry={() => onRetry(file.path)} />
          )}
        </div>
      ) : null}
    </section>
  );
});
