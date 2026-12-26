import { FileIcon, FolderIcon, FolderOpenIcon } from "lucide-react";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo } from "react";
import { useT } from "~/i18n";
import { basename } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useStore } from "~/state/store";
import { Spinner } from "../../ui/primitives";
import { RowActions } from "./RowActions";
import { type FolderFailure, flattenTree, type TreeRow, treeStep } from "./treeModel";
import { loadFolder, patchTree, refreshTree, toggleFolder, useFileTrees } from "./treeStore";
import { useRowWindow } from "./useRowWindow";
import { useTurnEnd } from "./useTurnEnd";

const ROW_HEIGHT = 28;
const INDENT = 14;
const EDGE = 8;
/** Notes line up with the names of the entries they stand in for. */
const NOTE_INSET = 32;

const NO_ROWS: TreeRow[] = [];

export interface FileOpeners {
  /** Shows a file where the tree is. */
  onOpen: (path: string) => void;
  /** Opens it as a tab of its own: a double or a middle click. */
  onOpenTab: (path: string) => void;
}

/** Handlers for a file row. A middle press would otherwise start the browser's autoscroll. */
export function fileHandlers(path: string, { onOpen, onOpenTab }: FileOpeners) {
  return {
    onClick: () => onOpen(path),
    onDoubleClick: () => onOpenTab(path),
    onMouseDown: (event: React.MouseEvent) => {
      if (event.button === 1) event.preventDefault();
    },
    onAuxClick: (event: React.MouseEvent) => {
      if (event.button === 1) onOpenTab(path);
    },
  };
}

interface EntryRowProps extends FileOpeners {
  id: string;
  threadId: string;
  cwd: string;
  path: string;
  name: string;
  isDir: boolean;
  depth: number;
  open: boolean;
  loading: boolean;
  position: number;
  siblings: number;
  active: boolean;
  canMention: boolean;
}

const EntryRow = memo(function EntryRow(props: EntryRowProps) {
  const { id, threadId, cwd, path, name, isDir, depth, open, loading, position, siblings, active, canMention, onOpen, onOpenTab } = props;
  const Icon = isDir ? (open ? FolderOpenIcon : FolderIcon) : FileIcon;
  return (
    <div
      id={id}
      role="treeitem"
      aria-label={name}
      aria-level={depth + 1}
      aria-posinset={position}
      aria-setsize={siblings}
      aria-expanded={isDir ? open : undefined}
      aria-selected={active}
      aria-busy={loading || undefined}
      title={path || cwd}
      {...(isDir ? { onClick: () => toggleFolder(cwd, path) } : fileHandlers(path, { onOpen, onOpenTab }))}
      style={{ height: ROW_HEIGHT, paddingInlineStart: EDGE + depth * INDENT }}
      className={cn(
        "group/file flex cursor-pointer select-none items-center gap-2 rounded-lg pe-1 text-sm text-secondary-foreground hover:bg-muted",
        active && "bg-secondary text-foreground ring-inset ring-ring hover:bg-secondary group-focus-visible/tree:ring-2",
      )}
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {loading ? <Spinner className="me-1 size-3.5 shrink-0 text-muted-foreground" /> : null}
      <RowActions threadId={threadId} cwd={cwd} path={path} folder={isDir} canMention={canMention} active={active} />
    </div>
  );
});

function useFailureText() {
  const t = useT();
  return (failure: FolderFailure) => (failure.code === "unauthorized" ? t("files.outside") : failure.message);
}

/** The working folder as a tree. Folders load when they open; only the rows near the viewport render. */
export function FileTree({ threadId, cwd, canMention, onOpen, onOpenTab }: FileOpeners & { threadId: string; cwd: string; canMention: boolean }) {
  const t = useT();
  const treeId = useId();
  const failureText = useFailureText();
  const connected = useStore((s) => s.connection === "open");
  const open = useFileTrees((s) => s.trees[cwd]?.open);
  const folders = useFileTrees((s) => s.trees[cwd]?.folders);
  const active = useFileTrees((s) => s.trees[cwd]?.active ?? null);
  const reveal = useFileTrees((s) => s.trees[cwd]?.reveal ?? null);
  const rows = useMemo(() => (open && folders ? flattenTree(basename(cwd) || cwd, open, folders) : NO_ROWS), [cwd, open, folders]);
  const { ref, measure, scrollTo, start, end } = useRowWindow(rows.length, ROW_HEIGHT);

  useEffect(() => {
    if (connected) refreshTree(cwd);
  }, [cwd, connected]);
  useTurnEnd(threadId, () => refreshTree(cwd));

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.scrollTop = useFileTrees.getState().trees[cwd]?.scrollTop ?? 0;
    measure();
    return () => patchTree(cwd, { scrollTop: node.scrollTop });
  }, [cwd, ref, measure]);

  useEffect(() => {
    if (reveal === null) return;
    const index = rows.findIndex((row) => row.kind === "entry" && row.path === reveal);
    if (index < 0) return;
    scrollTo(index);
    patchTree(cwd, { reveal: null });
  }, [cwd, reveal, rows, scrollTo]);

  const openFile = useCallback(
    (path: string) => {
      patchTree(cwd, { active: path, reveal: null });
      onOpen(path);
    },
    [cwd, onOpen],
  );

  const move = (path: string) => {
    patchTree(cwd, { active: path, reveal: null });
    scrollTo(rows.findIndex((row) => row.kind === "entry" && row.path === path));
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return;
    const step = treeStep(rows, active, event.key);
    if (!step) return;
    event.preventDefault();
    event.stopPropagation();
    if ("move" in step) move(step.move);
    else if ("toggle" in step) toggleFolder(cwd, step.toggle);
    else openFile(step.open);
  };

  const rowId = (index: number) => `${treeId}-${index}`;
  const activeIndex = active === null ? -1 : rows.findIndex((row) => row.kind === "entry" && row.path === active);

  return (
    <div
      ref={ref}
      data-entry
      role="tree"
      aria-label={t("panel.workspace")}
      aria-activedescendant={activeIndex >= start && activeIndex < end ? rowId(activeIndex) : undefined}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onScroll={measure}
      onFocus={(event) => {
        if (event.target === event.currentTarget && activeIndex < 0 && rows[0] && event.currentTarget.matches(":focus-visible")) move("");
      }}
      className="group/tree min-h-0 flex-1 overflow-y-auto px-2 pb-2 outline-none"
    >
      <div role="none" style={{ height: rows.length * ROW_HEIGHT }}>
        <div role="none" style={{ transform: `translateY(${start * ROW_HEIGHT}px)` }}>
          {rows.slice(start, end).map((row, offset) =>
            row.kind === "entry" ? (
              <EntryRow
                key={row.path}
                id={rowId(start + offset)}
                threadId={threadId}
                cwd={cwd}
                path={row.path}
                name={row.name}
                isDir={row.isDir}
                depth={row.depth}
                open={row.open}
                loading={row.loading}
                position={row.position}
                siblings={row.siblings}
                active={start + offset === activeIndex}
                canMention={canMention}
                onOpen={openFile}
                onOpenTab={onOpenTab}
              />
            ) : (
              <div
                key={`${row.kind}:${row.path}`}
                role="none"
                style={{ height: ROW_HEIGHT, paddingInlineStart: row.depth * INDENT + NOTE_INSET }}
                className="flex items-center gap-2 pe-2 text-xs text-muted-foreground"
              >
                {row.kind === "empty" ? (
                  <span className="truncate">{t("files.empty")}</span>
                ) : (
                  <>
                    <span role="alert" className="min-w-0 truncate text-destructive-foreground" title={failureText(row.failure)}>
                      {failureText(row.failure)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void loadFolder(cwd, row.path)}
                      className="shrink-0 cursor-pointer rounded text-link outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {t("common.retry")}
                    </button>
                  </>
                )}
              </div>
            ),
          )}
        </div>
      </div>
    </div>
  );
}
