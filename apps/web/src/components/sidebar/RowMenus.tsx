import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CodeIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  FolderMinusIcon,
  FolderOpenIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  ScrollTextIcon,
  SquareTerminalIcon,
} from "lucide-react";
import type { ThreadSummary } from "~/api/types";
import { useT } from "~/i18n";
import { copyText } from "~/lib/utils";
import { actions, hasUnseenFailure, useIsLocalDesktop, useStore } from "~/state/store";
import { toast } from "~/state/toast";
import { ThreadConnectionMenuItem, ThreadCopyMarkdownMenuItem, ThreadDeleteMenuItem, ThreadResumeMenuItem, ThreadUnreadMenuItem, toggleThreadArchive } from "../ThreadMenuActions";
import { MenuItem, MenuSeparator } from "../ui/overlay";
import { useSidebarDialogs } from "./SidebarDialogs";
import type { ProjectRef } from "./sidebarModel";

function copy(text: string, t: ReturnType<typeof useT>) {
  void copyText(text).then((ok) => (ok ? toast.success(t("common.copied")) : undefined));
}

export function ThreadMenuItems({ thread: opened }: { thread: ThreadSummary }) {
  const t = useT();
  const local = useIsLocalDesktop();
  const dialogs = useSidebarDialogs();
  const thread = useStore((s) => s.threads[opened.id]) ?? opened;
  const cwd = thread.cwd?.trim() ? thread.cwd : null;
  const failureId = hasUnseenFailure(thread) ? thread.unseenFailureId : null;
  return (
    <>
      {failureId ? (
        <MenuItem onClick={() => void actions.acknowledgeFailure(thread.id, failureId)}>
          <EyeIcon />
          {t("thread.acknowledgeFailure")}
        </MenuItem>
      ) : null}
      <MenuItem onClick={() => dialogs.renameThread(thread)}>
        <PencilIcon />
        {t("thread.rename")}
      </MenuItem>
      <MenuItem onClick={() => void actions.updateThread(thread.id, { pinned: !thread.pinned })}>
        {thread.pinned ? <PinOffIcon /> : <PinIcon />}
        {thread.pinned ? t("thread.unpin") : t("thread.pin")}
      </MenuItem>
      <ThreadUnreadMenuItem thread={thread} />
      <MenuItem onClick={() => toggleThreadArchive(thread, t)}>
        {thread.archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
        {thread.archived ? t("thread.unarchive") : t("thread.archive")}
      </MenuItem>
      {cwd && local ? (
        <>
          <MenuSeparator />
          <MenuItem onClick={() => void actions.openExternal(cwd, "folder")}>
            <FolderOpenIcon />
            {t("open.folder")}
          </MenuItem>
          <ThreadResumeMenuItem thread={thread} cwd={cwd} />
        </>
      ) : null}
      <MenuSeparator />
      <ThreadCopyMarkdownMenuItem thread={thread} />
      <MenuItem onClick={() => copy(thread.nativeId, t)}>
        <CopyIcon />
        {t("thread.copyId")}
      </MenuItem>
      {!local ? <ThreadResumeMenuItem thread={thread} cwd={cwd} /> : null}
      {cwd ? (
        <MenuItem onClick={() => copy(cwd, t)}>
          <CopyIcon />
          {t("open.copyPath")}
        </MenuItem>
      ) : null}
      <MenuItem
        onClick={() => {
          actions.navigate({ view: "thread", threadId: thread.id });
          actions.openRawDrawer();
        }}
      >
        <ScrollTextIcon />
        {t("thread.rawLog")}
      </MenuItem>
      <ThreadConnectionMenuItem thread={thread} />
      <ThreadDeleteMenuItem thread={thread} onDelete={dialogs.deleteThread} />
    </>
  );
}

export function ProjectMenuItems({ project: opened }: { project: ProjectRef }) {
  const t = useT();
  const local = useIsLocalDesktop();
  const dialogs = useSidebarDialogs();
  const project = useStore((s) => s.projects.find(({ path }) => path === opened.path)) ?? opened;
  return (
    <>
      {project.exists ? (
        <MenuItem onClick={() => actions.navigate({ view: "new", projectPath: project.path, agentId: null })}>
          <PlusIcon />
          {t("sidebar.newThread")}
        </MenuItem>
      ) : null}
      <MenuItem onClick={() => void actions.updateProject(project.path, { pinned: !project.pinned })}>
        {project.pinned ? <PinOffIcon /> : <PinIcon />}
        {project.pinned ? t("sidebar.unpin") : t("sidebar.pin")}
      </MenuItem>
      <MenuItem onClick={() => void actions.updateProject(project.path, { hidden: !project.hidden })}>
        {project.hidden ? <EyeIcon /> : <EyeOffIcon />}
        {project.hidden ? t("sidebar.unhide") : t("sidebar.hide")}
      </MenuItem>
      <MenuItem onClick={() => dialogs.archiveProject(project)}>
        <ArchiveIcon />
        {t("sidebar.archiveProjectThreads")}
      </MenuItem>
      {local && project.exists ? (
        <>
          <MenuSeparator />
          <MenuItem onClick={() => void actions.openExternal(project.path, "folder")}>
            <FolderOpenIcon />
            {t("open.folder")}
          </MenuItem>
          <MenuItem onClick={() => void actions.openExternal(project.path, "terminal")}>
            <SquareTerminalIcon />
            {t("open.terminal")}
          </MenuItem>
          <MenuItem onClick={() => void actions.openExternal(project.path, "editor")}>
            <CodeIcon />
            {t("open.editor")}
          </MenuItem>
        </>
      ) : null}
      <MenuSeparator />
      <MenuItem onClick={() => copy(project.path, t)}>
        <CopyIcon />
        {t("open.copyPath")}
      </MenuItem>
      <MenuItem destructive onClick={() => dialogs.removeProject(project)}>
        <FolderMinusIcon />
        {t("sidebar.remove")}
      </MenuItem>
    </>
  );
}
