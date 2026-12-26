import { ArchiveIcon, ArchiveRestoreIcon, ChevronRightIcon } from "lucide-react";
import { memo } from "react";
import type { ThreadSummary } from "~/api/types";
import { useT } from "~/i18n";
import { relativeTime } from "~/lib/format";
import { cn } from "~/lib/utils";
import { actions } from "~/state/store";
import { threadAttention } from "~/state/threadState";
import { toggleThreadArchive } from "../ThreadMenuActions";
import { Spinner } from "../ui/primitives";
import { RowButton, RowMenuButton } from "./RowActions";
import { StatusDot } from "./StatusDot";

export const ThreadRow = memo(function ThreadRow({
  thread,
  clock,
  active,
  unread,
  attaching,
  menuOpen,
  context,
  parentId,
  childrenOpen,
  onToggleChildren,
}: {
  thread: ThreadSummary;
  /** The time its age is read against; see `rowClock`. */
  clock: number;
  active: boolean;
  unread: boolean;
  attaching: boolean;
  menuOpen: boolean;
  context?: string;
  /** Set for a linked child listed under its parent: opening it shows the parent with the child in the side panel. */
  parentId?: string;
  childrenOpen: boolean;
  onToggleChildren: (threadId: string, open: boolean) => void;
}) {
  const t = useT();
  const attention = threadAttention(thread);
  const childrenLabel = childrenOpen ? t("sidebar.hideChildren") : t("sidebar.showChildren");
  const open = () => {
    actions.navigate({ view: "thread", threadId: parentId ?? thread.id });
    if (parentId) actions.openChildDrawer(thread.id, parentId);
  };
  return (
    <div data-menu-open={menuOpen || undefined} className={cn("group/row relative h-8 py-px", parentId ? "ps-9" : "ps-5")}>
      <button
        type="button"
        aria-current={active ? "page" : undefined}
        onClick={open}
        title={context ? `${thread.title} · ${thread.cwd ?? context}` : thread.title}
        className={cn(
          "group/sidebar-row flex size-full items-center gap-2 rounded-lg ps-2.5 pe-2 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          active ? "bg-sidebar-row-active" : "group-hover/row:bg-sidebar-row-hover group-data-menu-open/row:bg-sidebar-row-hover",
        )}
      >
        {/* The title fades out under the buttons that take the place of the age. */}
        <span className="flex min-w-0 flex-1 items-center gap-2 group-hover/row:[mask-image:linear-gradient(to_left,transparent_16px,black_44px)] group-has-[:focus-visible]/row:[mask-image:linear-gradient(to_left,transparent_16px,black_44px)] group-data-menu-open/row:[mask-image:linear-gradient(to_left,transparent_16px,black_44px)]">
          <span
            className={cn(
              "min-w-0 flex-1 truncate group-hover/row:text-foreground",
              active ? "text-foreground" : thread.archived ? "text-muted-foreground" : "text-secondary-foreground",
            )}
          >
            {thread.title}
          </span>
          {context ? <span className="max-w-[35%] shrink-0 truncate text-xs text-muted-foreground">{context}</span> : null}
        </span>
        <span className="flex min-w-5 shrink-0 items-center justify-end gap-1.5 text-xs text-muted-foreground tabular-nums group-hover/row:invisible group-has-[:focus-visible]/row:invisible group-data-menu-open/row:invisible">
          {attaching ? (
            <Spinner className="size-3.5" aria-label={t("thread.attaching")} />
          ) : attention ? (
            <StatusDot status={attention} />
          ) : (
            <>
              {unread ? <StatusDot status="unread" /> : null}
              {relativeTime(thread.updatedAt, t, clock)}
            </>
          )}
        </span>
      </button>
      {thread.childCount > 0 && !parentId ? (
        <RowButton
          label={childrenLabel}
          title={`${t("sidebar.children", { n: thread.childCount })} · ${childrenLabel}`}
          aria-expanded={childrenOpen}
          onClick={() => onToggleChildren(thread.id, !childrenOpen)}
          className={cn(
            "absolute start-0.5 top-[7px] size-[18px] rounded-sm",
            !childrenOpen && "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
          )}
        >
          <ChevronRightIcon className={cn("size-3.5! transition-transform duration-150 motion-reduce:transition-none", childrenOpen && "rotate-90")} />
        </RowButton>
      ) : null}
      <span className="absolute end-1 top-1 hidden group-hover/row:flex group-has-[:focus-visible]/row:flex group-data-menu-open/row:flex">
        {parentId ? null : (
          <RowButton label={thread.archived ? t("thread.unarchive") : t("thread.archive")} onClick={() => toggleThreadArchive(thread, t)}>
            {thread.archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
          </RowButton>
        )}
        <RowMenuButton open={menuOpen} />
      </span>
    </div>
  );
});
