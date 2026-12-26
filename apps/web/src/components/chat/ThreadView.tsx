import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ChevronRightIcon,
  CodeIcon,
  CopyIcon,
  CornerLeftUpIcon,
  DownloadIcon,
  FolderIcon,
  FolderGit2Icon,
  FolderOpenIcon,
  GitBranchIcon,
  GitForkIcon,
  HashIcon,
  LockIcon,
  NotebookTextIcon,
  EllipsisVerticalIcon,
  PanelRightIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  ScrollTextIcon,
  SquareArrowOutUpRightIcon,
  SquareTerminalIcon,
} from "lucide-react";
import { type CSSProperties, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useT } from "~/i18n";
import { basename, tildePath } from "~/lib/format";
import { exportThreadAsMarkdown } from "~/lib/exportThread";
import { formatShortcut, useBinding } from "~/lib/keyboard";
import { cn, copyText } from "~/lib/utils";
import { usePrefs } from "~/state/prefs";
import { type OpenThread, actions, useIsLocalDesktop, useStore } from "~/state/store";
import { errorMessage, toast } from "~/state/toast";
import { DeleteThreadDialog } from "../DeleteThreadDialog";
import { OverviewCard } from "../OverviewCard";
import { RightDrawer } from "../RightDrawer";
import { TitleBar } from "../TitleBar";
import { UpdateButton } from "../UpdateButton";
import { isQuickChatFolder } from "~/lib/quickChats";
import { ThreadConnectionMenuItem, ThreadCopyMarkdownMenuItem, ThreadDeleteMenuItem, ThreadResumeMenuItem, ThreadUnreadMenuItem, toggleThreadArchive } from "../ThreadMenuActions";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuSub, MenuSubPopup, MenuSubTrigger, MenuTrigger, Tip } from "../ui/overlay";
import { Badge, Spinner } from "../ui/primitives";
import { RpcFailure } from "~/api/protocol";
import { RequestItem } from "./Items";
import { SignInCard } from "./NewThread";
import { prepare, recordedLabel } from "./optionChoices";
import { sourceLabel } from "./sourceLabel";
import { needsAuth, ThreadComposer } from "./ThreadComposer";
import { Timeline, isPendingRequest } from "./Timeline";

let expandChildrenOnLoad = new URLSearchParams(location.search).get("expand") === "children";

const MAX_AUTO_RETRIES = 2;

export function ThreadView({ threadId }: { threadId: string }) {
  const t = useT();
  const thread = useStore((s) => s.open[threadId]);
  const summary = useStore((s) => s.threads[threadId] ?? s.open[threadId]?.summary);
  const [failure, setFailure] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [autoRetries, setAutoRetries] = useState(0);
  const agent = useStore((s) => s.agents.find((a) => a.id === (summary?.agentId ?? threadId.split(":")[0])));

  useEffect(() => {
    setAutoRetries(0);
  }, [threadId]);

  useEffect(() => {
    let active = true;
    setFailure(null);
    actions.retain(threadId);
    actions.openThread(threadId).catch((error: unknown) => {
      if (active) setFailure(error ?? true);
    });
    return () => {
      active = false;
      actions.release(threadId);
    };
  }, [threadId, attempt]);

  const disconnected = failure instanceof RpcFailure && failure.code === "disconnected";
  const retryExhausted = disconnected && autoRetries >= MAX_AUTO_RETRIES;
  const connection = useStore((s) => s.connection);
  useEffect(() => {
    if (!disconnected || connection !== "open") return;
    if (autoRetries < MAX_AUTO_RETRIES) {
      setAutoRetries((n) => n + 1);
      setAttempt((n) => n + 1);
    }
  }, [disconnected, connection, autoRetries]);

  useEffect(() => {
    if (thread) setAutoRetries(0);
  }, [thread]);

  useEffect(() => {
    if (retryExhausted) actions.clearResumedThread(threadId);
  }, [retryExhausted, threadId]);

  const firstChild = useStore((s) => {
    if (!expandChildrenOnLoad) return undefined;
    for (const item of s.open[threadId]?.items ?? []) if (item.type === "tool_call" && item.childThreadIds[0]) return item.childThreadIds[0];
    return undefined;
  });
  useEffect(() => {
    if (!firstChild || !expandChildrenOnLoad) return;
    expandChildrenOnLoad = false;
    actions.openChildDrawer(firstChild);
  }, [firstChild]);

  const retry = () => {
    setAutoRetries(0);
    setAttempt((n) => n + 1);
  };

  const leaveThread = () => {
    actions.navigate({ view: "empty" }, true);
    if (!window.matchMedia?.("(min-width: 48rem)").matches) {
      useStore.setState({ mobileSidebarOpen: true });
    }
  };

  const docked = useStore((s) => !!s.rightDrawer);
  const maximized = useStore((s) => s.panelMaximized);
  const sheetRef = useRef<HTMLDivElement>(null);
  const overviewFits = useStore((s) => s.overviewFits);
  const overviewWanted = usePrefs((s) => s.overviewOpen);
  const beside = !!thread && !docked && overviewFits && overviewWanted;

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", docked && "md:min-w-[23rem]", maximized && "md:hidden")}>
        {summary ? <ThreadHeader thread={thread} threadId={threadId} /> : <TitleBar slot="main">{!failure ? <Spinner className="size-3.5 text-muted-foreground" /> : null}</TitleBar>}
        <div
          ref={sheetRef}
          className="sheet flex min-h-0 flex-1 flex-col"
          data-dock={docked ? "start" : undefined}
          style={beside ? ({ "--overview-room": `${OVERVIEW_WIDTH_PX}px` } as CSSProperties) : undefined}
        >
        {failure && !thread ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-(--workspace-gutter) text-center text-sm text-muted-foreground">
            {needsAuth(failure) && agent ? (
              <SignInCard agent={agent} onDone={retry} />
            ) : disconnected && !retryExhausted ? (
              <span className="flex items-center gap-2">
                <Spinner className="size-3.5" />
                {t("thread.reconnecting")}
              </span>
            ) : retryExhausted ? (
              <>
                <span className="max-w-md">{t("thread.loadDisconnected")}</span>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button size="sm" variant="outline" onClick={retry}>
                    {t("common.retry")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={leaveThread}>
                    {t("thread.backToList")}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <span>{t("thread.notFound")}</span>
                {failure instanceof RpcFailure ? <span className="max-w-lg text-center text-xs">{failure.message}</span> : null}
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button size="sm" variant="outline" onClick={retry}>
                    {t("common.retry")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={leaveThread}>
                    {t("thread.backToList")}
                  </Button>
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            <Timeline threadId={threadId} dockRequests isPrimary />
            <div className="shrink-0 ps-(--workspace-gutter) pe-[calc(var(--workspace-gutter)+var(--scroller-gutter)+var(--overview-room,0px))] pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              {thread ? (
                <>
                  <DockedRequests thread={thread} />
                  <ThreadComposer thread={thread} />
                </>
              ) : null}
            </div>
          </>
        )}
        {thread ? <OverviewSlot threadId={threadId} sheetRef={sheetRef} /> : null}
        </div>
      </div>
      <RightDrawer threadId={threadId} />
    </div>
  );
}

/** Questions and approvals the agent is waiting on sit above the composer, outside the scroller,
 * so reading back through the thread never hides them. */
function DockedRequests({ thread }: { thread: OpenThread }) {
  const pending = useMemo(() => thread.items.filter(isPendingRequest), [thread.items]);
  const threadId = thread.summary.id;

  if (pending.length === 0) return null;
  return (
    <div className="mx-auto mb-2 flex max-h-[55vh] w-full max-w-(--chat-content-max-width) flex-col gap-2 overflow-y-auto">
      {pending.map((item) => (
        <div key={item.id} data-item-id={item.id} data-docked-request>
          <RequestItem item={item} threadId={threadId} />
        </div>
      ))}
    </div>
  );
}

function InlineTitle({ threadId, title, editing, onEditingChange }: { threadId: string; title: string; editing: boolean; onEditingChange: (editing: boolean) => void }) {
  const t = useT();
  const settled = useRef(false);
  useEffect(() => {
    if (editing) settled.current = false;
  }, [editing]);
  const finish = (value: string | null) => {
    if (settled.current) return;
    settled.current = true;
    const next = value?.trim();
    if (next && next !== title) void actions.updateThread(threadId, { title: next });
    onEditingChange(false);
  };
  if (editing) {
    return (
      <input
        autoFocus
        defaultValue={title}
        aria-label={t("thread.renameTitle")}
        data-no-drag
        onFocus={(event) => event.currentTarget.select()}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            finish(event.currentTarget.value);
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            finish(null);
          }
        }}
        onBlur={(event) => finish(event.currentTarget.value)}
        className="-mx-1 h-6 min-w-0 flex-1 rounded-sm bg-transparent px-1 text-sm text-foreground outline-none ring-2 ring-ring/40"
      />
    );
  }
  return (
    <h1
      data-no-drag
      onDoubleClick={() => onEditingChange(true)}
      title={t("thread.renameDblClick")}
      className="min-w-0 cursor-default truncate text-sm font-normal text-foreground select-none"
    >
      {title}
    </h1>
  );
}

/** Narrower than this, the conversation keeps the whole sheet and the card floats over it. */
const OVERVIEW_ROOM_PX = 860;
const OVERVIEW_WIDTH_PX = 322;

/** The overview card at the top right of the sheet, over the scroller, whose scrollbar stays at the
 * edge. The text gives way to the card while there is room. */
function OverviewSlot({ threadId, sheetRef }: { threadId: string; sheetRef: RefObject<HTMLDivElement | null> }) {
  const fits = useStore((s) => s.overviewFits);
  const floating = useStore((s) => s.overviewFloating);
  const wanted = usePrefs((s) => s.overviewOpen);
  const docked = useStore((s) => !!s.rightDrawer);
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const measure = () => {
      const room = sheet.clientWidth >= OVERVIEW_ROOM_PX;
      if (room !== useStore.getState().overviewFits) useStore.setState({ overviewFits: room, overviewFloating: false });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(sheet);
    return () => observer.disconnect();
  }, [sheetRef]);
  if (docked || !(fits ? wanted : floating)) return null;
  return (
    <>
      {fits ? null : <div aria-hidden className="absolute inset-0 z-20" onClick={() => useStore.setState({ overviewFloating: false })} />}
      <div className="pointer-events-none absolute inset-y-0 right-0 z-20 max-w-full p-3 ps-0 *:pointer-events-auto" style={{ width: OVERVIEW_WIDTH_PX }}>
        <OverviewCard threadId={threadId} />
      </div>
    </>
  );
}

function OverviewToggle() {
  const t = useT();
  const shortcut = formatShortcut(useBinding("overview"));
  const wanted = usePrefs((s) => s.overviewOpen);
  const open = useStore((s) => !s.rightDrawer && (s.overviewFits ? wanted : s.overviewFloating));
  return (
    <Tip label={shortcut ? `${t("overview.toggle")} · ${shortcut}` : t("overview.toggle")} side="bottom">
      <Button size="icon-sm" variant="ghost-muted" aria-label={t("overview.toggle")} aria-pressed={open} className={cn(open && "bg-accent text-foreground")} onClick={actions.toggleOverview}>
        <NotebookTextIcon />
      </Button>
    </Tip>
  );
}

function OpenMenu({ cwd }: { cwd: string }) {
  const t = useT();
  return (
    <MenuSub>
      <MenuSubTrigger>
        <SquareArrowOutUpRightIcon />
        <span className="flex-1">{t("open.menu")}</span>
        <ChevronRightIcon className="size-3.5" />
      </MenuSubTrigger>
      <MenuSubPopup align="start" className="w-52">
        <MenuItem onClick={() => void actions.openExternal(cwd, "editor")}>
          <CodeIcon />
          {t("open.editor")}
        </MenuItem>
        <MenuItem onClick={() => void actions.openExternal(cwd, "terminal")}>
          <SquareTerminalIcon />
          {t("open.terminal")}
        </MenuItem>
        <MenuItem onClick={() => void actions.openExternal(cwd, "folder")}>
          <FolderOpenIcon />
          {t("open.folder")}
        </MenuItem>
      </MenuSubPopup>
    </MenuSub>
  );
}

function ThreadHeader({ thread, threadId }: { thread: OpenThread | undefined; threadId: string }) {
  const t = useT();
  const rawLogShortcut = formatShortcut(useBinding("rawLog"));
  const summary = useStore((s) => s.threads[threadId] ?? s.open[threadId]?.summary)!;
  const agent = useStore((s) => s.agents.find((a) => a.id === summary.agentId));
  const home = useStore((s) => s.app?.homeDir);
  const app = useStore((s) => s.app);
  const projects = useStore((s) => s.projects);
  const parent = useStore((s) => (summary.parent ? s.threads[summary.parent.threadId] : undefined));
  const projectName = useStore((s) => {
    const cwd = summary.cwd?.replace(/[\\/]+$/, "").toLowerCase();
    return cwd ? s.projects.find((project) => project.path.replace(/[\\/]+$/, "").toLowerCase() === cwd)?.name : undefined;
  });
  const local = useIsLocalDesktop();
  const attaching = useStore((s) => !!s.attaching[threadId]);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const docked = useStore((s) => !!s.rightDrawer);
  const panelShortcut = formatShortcut(useBinding("panel"));
  const cwd = summary.cwd?.trim() ? summary.cwd : null;
  const quickChat = isQuickChatFolder(cwd, projects, app);
  const branch = useStore((s) => (cwd && !quickChat ? s.gitStatus[cwd]?.branch : null));
  const worktrees = useStore((s) => (cwd && !quickChat ? s.worktrees[cwd] : undefined));
  const currentWorktree = worktrees?.isRepo ? worktrees.worktrees.find((w) => w.isCurrent && !w.isMain) : undefined;
  const idle = summary.status === "idle" || summary.status === "error";
  const modelOption = thread?.options.find((option) => option.category === "model");
  const model =
    (modelOption && prepare(modelOption, t).find((choice) => choice.value === modelOption.currentValue)?.label) ??
    (summary.model && recordedLabel(modelOption, summary.model, t));
  const source = summary.source !== "verre" ? t("thread.from", { source: sourceLabel(summary, agent?.name, t) }) : null;
  const projectLabel = cwd ? (quickChat ? t("sidebar.quickChats") : (projectName ?? basename(cwd))) : null;

  useEffect(() => {
    if (cwd && !quickChat && idle) {
      void actions.refreshGitStatus(cwd);
      void actions.refreshWorktrees(cwd);
    }
  }, [cwd, quickChat, idle]);

  const where = (
    <span className="flex flex-col gap-0.5 text-xs">
      <span className="flex items-center gap-1.5 font-medium">
        <span>{agent?.name ?? summary.agentId}</span>
        {model ? <span className="text-muted-foreground">· {model}</span> : null}
      </span>
      {branch ? (
        <span className="flex items-center gap-1 text-muted-foreground">
          <GitBranchIcon className="size-3 shrink-0" />
          <span className="font-mono text-[11px]">{branch}</span>
          {currentWorktree ? <span>· {t("worktree.badge")}</span> : null}
        </span>
      ) : null}
      {currentWorktree && worktrees ? (
        <span className="flex items-center gap-1 text-muted-foreground">
          <FolderGit2Icon className="size-3 shrink-0" />
          <span>{t("worktree.mainRepo", { path: tildePath(worktrees.mainRoot, home) })}</span>
        </span>
      ) : null}
      {cwd ? <span className="font-mono text-[11px] break-all text-muted-foreground">{tildePath(cwd, home)}</span> : null}
      {source ? <span className="text-muted-foreground">{source}</span> : null}
    </span>
  );

  return (
    <TitleBar slot="main" drag={!editing}>
      <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">
        {projectLabel ? (
          <>
            <Tip label={where} side="bottom">
              <button
                type="button"
                onClick={() => actions.navigate({ view: "new", projectPath: quickChat ? null : cwd, agentId: null })}
                className="min-w-0 max-w-48 shrink truncate rounded-sm text-secondary-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                {projectLabel}
              </button>
            </Tip>
            <span aria-hidden className="shrink-0 text-muted-foreground/60">/</span>
          </>
        ) : null}
        {summary.parent ? (
          <>
            <button
              type="button"
              onClick={() => actions.navigate({ view: "thread", threadId: summary.parent!.threadId })}
              className="min-w-0 max-w-44 shrink truncate rounded-sm text-secondary-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              title={t("thread.openParent")}
            >
              {parent?.title ?? t("thread.parent")}
            </button>
            <span aria-hidden className="shrink-0 text-muted-foreground/60">/</span>
          </>
        ) : null}
        <InlineTitle threadId={threadId} title={summary.title} editing={editing} onEditingChange={setEditing} />
        {attaching && !editing ? <Spinner className="size-3 shrink-0 text-muted-foreground" aria-label={t("thread.attaching")} /> : null}
        {summary.pinned && !editing ? <PinIcon className="size-3 shrink-0 text-muted-foreground/70" aria-label={t("thread.pinned")} /> : null}
      </div>
      {docked ? null : <UpdateButton />}
      <div className="flex shrink-0 items-center gap-0.5">
        {!summary.resumable ? (
          <Tip label={t("thread.readOnlyHint", { agent: agent?.name ?? summary.agentId })}>
            <Badge variant="warning" data-no-drag>
              <LockIcon />
              <span className="max-sm:hidden">{t("thread.readOnly")}</span>
            </Badge>
          </Tip>
        ) : null}
        {summary.archived ? <Badge variant="secondary">{t("sidebar.archived")}</Badge> : null}
        <Menu>
          <MenuTrigger render={<Button size="icon-sm" variant="ghost-muted" aria-label={t("thread.more")} />}>
            <EllipsisVerticalIcon />
          </MenuTrigger>
          <MenuPopup align="end" className="w-64">
            <MenuItem onClick={() => setEditing(true)}>
              <PencilIcon />
              {t("thread.rename")}
            </MenuItem>
            <MenuItem onClick={() => void actions.updateThread(threadId, { pinned: !summary.pinned })}>
              {summary.pinned ? <PinOffIcon /> : <PinIcon />}
              {summary.pinned ? t("thread.unpin") : t("thread.pin")}
            </MenuItem>
            <ThreadUnreadMenuItem thread={summary} />
            <MenuItem onClick={() => toggleThreadArchive(summary, t)}>
              {summary.archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
              {summary.archived ? t("thread.unarchive") : t("thread.archive")}
            </MenuItem>
            <ThreadResumeMenuItem thread={summary} cwd={cwd} />
            <MenuSeparator />
            <MenuSub>
              <MenuSubTrigger>
                <CopyIcon />
                <span className="flex-1">{t("common.copy")}</span>
                <ChevronRightIcon className="size-3.5" />
              </MenuSubTrigger>
              <MenuSubPopup align="start" className="w-56">
                {thread && thread.items.length > 0 ? <ThreadCopyMarkdownMenuItem thread={summary} /> : null}
                <MenuItem onClick={() => void copyText(summary.nativeId).then(() => toast.success(t("common.copied")))}>
                  <HashIcon />
                  {t("thread.copyId")}
                </MenuItem>
                {cwd ? (
                  <MenuItem onClick={() => void copyText(cwd).then(() => toast.success(t("common.copied")))}>
                    <FolderIcon />
                    {t("open.copyPath")}
                  </MenuItem>
                ) : null}
                {thread && thread.items.length > 0 ? (
                  <MenuItem
                    onClick={() => {
                      void exportThreadAsMarkdown(summary, agent?.name ?? summary.agentId).catch((error) => toast.error(errorMessage(error)));
                    }}
                  >
                    <DownloadIcon />
                    {t("thread.exportMarkdown")}
                  </MenuItem>
                ) : null}
              </MenuSubPopup>
            </MenuSub>
            {agent?.capabilities.fork.whole && summary.resumable ? (
              <MenuItem disabled={!idle} onClick={() => void actions.forkThread(threadId)}>
                <GitForkIcon />
                {t("thread.fork")}
              </MenuItem>
            ) : null}
            {local && cwd ? <OpenMenu cwd={cwd} /> : null}
            <MenuItem onClick={actions.openRawDrawer}>
              <ScrollTextIcon />
              {t("thread.rawLog")}
              {rawLogShortcut ? <kbd className="ms-auto font-sans text-xs text-muted-foreground">{rawLogShortcut}</kbd> : null}
            </MenuItem>
            {parent ? (
              <MenuItem onClick={() => actions.navigate({ view: "thread", threadId: parent.id })}>
                <CornerLeftUpIcon />
                <span className="min-w-0 truncate">{t("thread.openParent")}</span>
              </MenuItem>
            ) : null}
            <MenuSeparator />
            <ThreadConnectionMenuItem thread={summary} />
            <ThreadDeleteMenuItem thread={summary} onDelete={() => setDeleting(true)} />
            {cwd || source ? (
              <>
                <MenuSeparator />
                <div className="flex flex-col gap-0.5 px-2 py-1.5 text-xs text-muted-foreground">
                  {source ? <span>{source}</span> : null}
                  {cwd ? <span className="font-mono text-[11px] break-all text-muted-foreground/80">{tildePath(cwd, home)}</span> : null}
                </div>
              </>
            ) : null}
          </MenuPopup>
        </Menu>
        {docked ? null : <OverviewToggle />}
      </div>
      {docked ? null : (
        <Tip label={panelShortcut ? `${t("panel.toggle")} · ${panelShortcut}` : t("panel.toggle")} side="bottom">
          <Button size="icon-sm" variant="ghost-muted" aria-label={t("panel.toggle")} aria-pressed={false} onClick={actions.togglePanel}>
            <PanelRightIcon />
          </Button>
        </Tip>
      )}
      {deleting ? <DeleteThreadDialog thread={summary} onOpenChange={setDeleting} /> : null}
    </TitleBar>
  );
}
