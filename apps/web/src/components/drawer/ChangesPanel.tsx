import {
  ChevronDownIcon,
  ChevronUpIcon,
  Columns2Icon,
  EllipsisVerticalIcon,
  FoldVerticalIcon,
  RefreshCwIcon,
  Rows2Icon,
  SearchIcon,
  SpaceIcon,
  TableOfContentsIcon,
  UnfoldVerticalIcon,
  XIcon,
} from "lucide-react";
import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { GitFileChange, GitStatusResult } from "~/api/types";
import { useT } from "~/i18n";
import { relativeToCwd } from "~/lib/format";
import { cn } from "~/lib/utils";
import { actions, useStore } from "~/state/store";
import { mentionComposerPath } from "../chat/Composer";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger, Tip } from "../ui/overlay";
import { Spinner } from "../ui/primitives";
import { DrawerHeader } from "./DrawerHeader";
import { PanelNotice, PanelSkeleton } from "./files/PanelNotice";
import { Counts, FileName, FileSection, type ReviewFile } from "./review/FileSection";
import { type DiffRow, diffRows } from "./review/diffRows";
import { useEditedFiles } from "./review/editedFiles";
import { useGitDiffs } from "./review/useGitDiffs";
import { useReviewSearch } from "./review/useReviewSearch";

/** Converts a repo-root-relative path into a path relative to the thread's working directory. */
function relativePathForCwd(repoRoot: string | null | undefined, threadCwd: string | null, repoRelPath: string): string {
  if (!repoRoot || !threadCwd) return repoRelPath;
  const isWin = /^(?:[a-z]:[\\/]|\\\\)/i.test(repoRoot);
  const sep = (s: string) => (isWin ? s.replace(/^\\\\\?\\/, "").replace(/\\/g, "/") : s).replace(/\/+$/, "");
  const cleanRoot = sep(repoRoot);
  const cleanCwd = sep(threadCwd);
  const rel = (isWin ? repoRelPath.replace(/\\/g, "/") : repoRelPath).replace(/^\/+/, "");
  const norm = (s: string) => (isWin ? s.toLowerCase() : s);
  if (norm(cleanRoot) === norm(cleanCwd)) return rel;
  if (!norm(cleanCwd).startsWith(`${norm(cleanRoot)}/`)) return rel;
  const cwdSub = cleanCwd.slice(cleanRoot.length + 1).split("/").filter(Boolean);
  const targetParts = rel.split("/").filter(Boolean);
  let common = 0;
  while (common < cwdSub.length && common < targetParts.length && norm(cwdSub[common]!) === norm(targetParts[common]!)) {
    common += 1;
  }
  const ups = Array.from({ length: cwdSub.length - common }, () => "..");
  return [...ups, ...targetParts.slice(common)].join("/") || ".";
}

function splitPath(path: string) {
  const index = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return index < 0 ? { folder: "", name: path } : { folder: path.slice(0, index), name: path.slice(index + 1) };
}

/** Kept while the app runs, so every thread's review opens the way the last one was read. */
const remembered = { split: false, hideWhitespace: false, list: false };

function useRemembered(name: keyof typeof remembered) {
  const [value, setValue] = useState(remembered[name]);
  return [
    value,
    (next: boolean) => {
      remembered[name] = next;
      setValue(next);
    },
  ] as const;
}

/** Narrower than this, two columns of code would not be readable. The panel's default width clears it. */
const SPLIT_MIN_WIDTH = 540;
/** Narrower than this, the list of files lies over the diffs instead of beside them. */
const LIST_BESIDE_MIN_WIDTH = 480;
const LIST_WIDTH = 224;

function useRoom(ref: RefObject<HTMLElement | null>, list: boolean) {
  const [room, setRoom] = useState({ beside: true, split: true });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      const width = element.offsetWidth;
      const beside = width >= LIST_BESIDE_MIN_WIDTH;
      const split = width - (list && beside ? LIST_WIDTH : 0) >= SPLIT_MIN_WIDTH;
      setRoom((current) => (current.beside === beside && current.split === split ? current : { beside, split }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, list]);
  return room;
}

const NO_FILES: GitFileChange[] = [];
const NONE: ReadonlySet<string> = new Set();

/** Read-only view of what changed in the thread's folder: Git's working tree, or this thread's own
 * edits when the folder is not a repository. */
export function ChangesPanel({ threadId }: { threadId: string }) {
  const t = useT();
  const cwd = useStore((s) => (s.threads[threadId] ?? s.open[threadId]?.summary)?.cwd ?? null);
  if (!cwd) return <PanelNotice title={t("changes.noFolder")} />;
  return <Review key={`${threadId}\n${cwd}`} threadId={threadId} cwd={cwd} />;
}

function Review({ threadId, cwd }: { threadId: string; cwd: string }) {
  const t = useT();
  const canMention = useStore((s) => !!(s.threads[threadId] ?? s.open[threadId]?.summary)?.resumable);
  const status = useStore((s) => s.gitStatus[cwd]);
  const statusError = useStore((s) => s.gitStatusErrors[cwd]);
  const edited = useEditedFiles(threadId);
  const [refreshing, setRefreshing] = useState(true);
  const [ready, setReady] = useState(false);
  const [closed, setClosed] = useState(NONE);
  const [near, setNear] = useState(NONE);
  const [splitWanted, setSplitWanted] = useRemembered("split");
  const [hideWhitespace, setHideWhitespace] = useRemembered("hideWhitespace");
  const [list, setList] = useRemembered("list");
  const [searchOpen, setSearchOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const room = useRoom(rootRef, list);
  const split = splitWanted && room.split;
  const { diffs, load, retry, invalidate } = useGitDiffs(cwd);

  const refresh = useCallback(() => {
    setRefreshing(true);
    void actions.refreshGitStatus(cwd).finally(() => {
      setRefreshing(false);
      setReady(true);
    });
  }, [cwd]);
  useEffect(refresh, [refresh]);

  const repo = status?.isRepo ? status : null;
  const gitFiles = repo?.files ?? NO_FILES;
  const showEdited = edited.length > 0 && gitFiles.length === 0;
  const editsByPath = useMemo(() => new Map(edited.map((file) => [file.path, file])), [edited]);
  const files = useMemo<ReviewFile[]>(
    () =>
      showEdited
        ? edited.map(({ path, additions, deletions }) => ({ key: `e:${path}`, path, ...splitPath(relativeToCwd(path, cwd)), deleted: false, additions, deletions }))
        : gitFiles.map(({ path, status, additions, deletions }) => ({ key: `g:${path}`, path, ...splitPath(path), deleted: status === "deleted", additions, deletions })),
    [showEdited, edited, gitFiles, cwd],
  );
  const totals = useMemo(
    () => files.reduce((sum, file) => ({ additions: sum.additions + (file.additions ?? 0), deletions: sum.deletions + (file.deletions ?? 0) }), { additions: 0, deletions: 0 }),
    [files],
  );

  const rowsOf = useCallback(
    (file: ReviewFile): DiffRow[] | null => {
      const shape = { split, hideWhitespace };
      if (showEdited) {
        const edits = editsByPath.get(file.path);
        return !edits || edits.omitted.length > 0 ? null : edits.blocks.flatMap((block) => diffRows(block, shape));
      }
      const state = diffs[file.path];
      if (!state || state.status === "loading") return null;
      return state.status === "ready" && state.block ? diffRows(state.block, shape) : [];
    },
    [showEdited, editsByPath, diffs, split, hideWhitespace],
  );
  const search = useReviewSearch(bodyRef, files, rowsOf);
  const { searching } = search;
  // The thread's own edits are read by the section that shows them, so those stay until they are.
  const shown = searching ? files.filter((file) => (showEdited && !search.counts.has(file.key)) || (search.counts.get(file.key) ?? 0) > 0) : files;

  useEffect(() => {
    const root = bodyRef.current;
    if (!root || !ready || searching) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const keys = entries.flatMap((entry) => (entry.isIntersecting ? [(entry.target as HTMLElement).dataset.reviewFile!] : []));
        if (keys.length > 0) setNear((current) => (keys.every((key) => current.has(key)) ? current : new Set([...current, ...keys])));
      },
      { root, rootMargin: "800px 0px" },
    );
    for (const section of root.querySelectorAll("[data-review-file]")) observer.observe(section);
    return () => observer.disconnect();
  }, [ready, searching, files]);

  /** A newer status means the files changed again, so what was read before it is old. */
  const readFor = useRef<{ status: GitStatusResult | undefined } | null>(null);
  useEffect(() => {
    if (!ready || readFor.current?.status === status) return;
    const first = readFor.current === null;
    readFor.current = { status };
    if (first) return;
    invalidate(new Set(gitFiles.filter((file) => near.has(`g:${file.path}`)).map((file) => file.path)));
  }, [ready, status, gitFiles, near, invalidate]);

  useEffect(() => {
    if (!ready || showEdited) return;
    load(files.filter((file) => searching || (near.has(file.key) && !closed.has(file.key))).map((file) => file.path));
  }, [ready, showEdited, files, near, closed, searching, load]);

  const repoRoot = repo?.root ?? null;
  const onToggle = useCallback(
    (file: ReviewFile) =>
      setClosed((current) => {
        const next = new Set(current);
        if (!next.delete(file.key)) next.add(file.key);
        return next;
      }),
    [],
  );
  const onMention = useCallback(
    (file: ReviewFile) => mentionComposerPath(threadId, showEdited ? file.path : relativePathForCwd(repoRoot, cwd, file.path)),
    [threadId, showEdited, repoRoot, cwd],
  );
  const reveal = (file: ReviewFile) => {
    if (closed.has(file.key)) onToggle(file);
    if (!room.beside) setList(false);
    bodyRef.current?.querySelector(`[data-review-file="${CSS.escape(file.key)}"]`)?.scrollIntoView({ block: "start" });
  };

  const allClosed = files.length > 0 && files.every((file) => closed.has(file.key));
  const closeSearch = () => {
    setSearchOpen(false);
    search.setQuery("");
  };

  return (
    <div ref={rootRef} className="flex min-h-0 flex-1 flex-col">
      <DrawerHeader>
        {searchOpen ? (
          <SearchBar search={search} onClose={closeSearch} />
        ) : files.length > 0 ? (
          <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground" title={repo?.branch ?? undefined}>
            <span className="truncate">{files.length === 1 ? t("changes.countOne") : t("changes.count", { n: files.length })}</span>
            <Counts {...totals} />
          </span>
        ) : null}
        <div className="ms-auto flex shrink-0 items-center gap-0.5">
          <Menu>
            <MenuTrigger render={<Button size="icon-sm" variant="ghost-muted" aria-label={t("thread.more")} />}>
              {refreshing && ready ? <Spinner className="size-3.5" /> : <EllipsisVerticalIcon />}
            </MenuTrigger>
            <MenuPopup align="end" className="w-60">
              <MenuItem disabled={!room.split} onClick={() => setSplitWanted(!split)}>
                {split ? <Rows2Icon /> : <Columns2Icon />}
                {t(split ? "changes.unified" : "changes.split")}
              </MenuItem>
              <MenuItem onClick={() => setHideWhitespace(!hideWhitespace)}>
                <SpaceIcon />
                {t(hideWhitespace ? "changes.showWhitespace" : "changes.hideWhitespace")}
              </MenuItem>
              <MenuItem disabled={files.length === 0} onClick={() => setClosed(allClosed ? NONE : new Set(files.map((file) => file.key)))}>
                {allClosed ? <UnfoldVerticalIcon /> : <FoldVerticalIcon />}
                {t(allClosed ? "changes.expandAll" : "changes.collapseAll")}
              </MenuItem>
              <MenuItem disabled={refreshing} onClick={refresh}>
                <RefreshCwIcon />
                {t("changes.refresh")}
              </MenuItem>
            </MenuPopup>
          </Menu>
          {searchOpen ? null : (
            <Tip label={t("changes.search")} side="bottom">
              <Button size="icon-sm" variant="ghost-muted" aria-label={t("changes.search")} disabled={files.length === 0} onClick={() => setSearchOpen(true)}>
                <SearchIcon />
              </Button>
            </Tip>
          )}
          <Tip label={t("panel.sidebar")} side="bottom">
            <Button size="icon-sm" variant="ghost-muted" aria-label={t("panel.sidebar")} aria-pressed={list} className={cn(list && "bg-secondary text-foreground")} onClick={() => setList(!list)}>
              <TableOfContentsIcon />
            </Button>
          </Tip>
        </div>
      </DrawerHeader>
      <div className="relative flex min-h-0 flex-1">
        <div ref={bodyRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          {statusError ? <PanelNotice title={statusError} onRetry={refresh} className={files.length > 0 ? "py-4" : undefined} /> : null}
          {showEdited ? <p className="border-b px-3 py-2 text-xs text-muted-foreground">{repo ? t("changes.cleanEdited") : t("changes.notRepo")}</p> : null}
          {shown.map((file) => (
            <FileSection
              key={file.key}
              file={file}
              threadId={threadId}
              openCwd={showEdited ? cwd : (repoRoot ?? cwd)}
              open={searching || !closed.has(file.key)}
              near={searching || near.has(file.key)}
              state={showEdited ? undefined : diffs[file.path]}
              edits={showEdited ? editsByPath.get(file.path) : undefined}
              split={split}
              hideWhitespace={hideWhitespace}
              onToggle={onToggle}
              onRetry={retry}
              onMention={canMention ? onMention : undefined}
            />
          ))}
          {searching && shown.length === 0 && !search.pending ? <PanelNotice title={t("find.noResults")} /> : null}
          {files.length > 0 || statusError ? null : status === undefined && refreshing ? (
            <PanelSkeleton />
          ) : (
            <PanelNotice title={repo ? t("changes.clean") : t("changes.notRepoEmpty")} />
          )}
        </div>
        {list && files.length > 0 ? (
          <nav
            aria-label={t("changes.filesChanged")}
            style={{ width: LIST_WIDTH }}
            className={cn("shrink-0 overflow-y-auto border-s bg-background p-2", !room.beside && "absolute inset-y-0 end-0 z-20 shadow-raised")}
          >
            <h2 className="px-2 pt-1 pb-2 text-sm text-muted-foreground">{t("changes.filesChanged")}</h2>
            {files.map((file) => (
              <button
                key={file.key}
                type="button"
                title={file.path}
                onClick={() => reveal(file)}
                className="flex h-8 w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-start text-sm outline-none [contain-intrinsic-height:2rem] [content-visibility:auto] hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <FileName file={file} />
              </button>
            ))}
          </nav>
        ) : null}
      </div>
    </div>
  );
}

function SearchBar({ search, onClose }: { search: ReturnType<typeof useReviewSearch>; onClose: () => void }) {
  const t = useT();
  const { total, index, searching, pending } = search;
  return (
    <div role="search" className="flex min-w-0 flex-1 items-center gap-0.5">
      <input
        autoFocus
        value={search.typed}
        aria-label={t("changes.search")}
        placeholder={t("changes.search")}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => search.setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === "Enter") search.move(event.shiftKey ? -1 : 1);
          else if (event.key === "Escape") onClose();
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
        className="h-7 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-placeholder"
      />
      {pending ? <Spinner className="size-3.5 shrink-0 text-muted-foreground" /> : null}
      {searching ? (
        <span aria-live="polite" className="shrink-0 px-1 text-xs tabular-nums text-muted-foreground">
          {total > 0 ? `${index + 1}/${total}` : pending ? "" : t("find.noResults")}
        </span>
      ) : null}
      <Button size="icon-xs" variant="ghost-muted" title={t("find.previous")} aria-label={t("find.previous")} disabled={total === 0} onClick={() => search.move(-1)}>
        <ChevronUpIcon />
      </Button>
      <Button size="icon-xs" variant="ghost-muted" title={t("find.next")} aria-label={t("find.next")} disabled={total === 0} onClick={() => search.move(1)}>
        <ChevronDownIcon />
      </Button>
      <Button size="icon-xs" variant="ghost-muted" title={t("find.close")} aria-label={t("find.close")} onClick={onClose}>
        <XIcon />
      </Button>
    </div>
  );
}

export { useEditedFiles } from "./review/editedFiles";
