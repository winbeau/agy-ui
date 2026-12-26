import { ChevronRightIcon, FolderPlusIcon, PlusIcon } from "lucide-react";
import { memo, useState } from "react";
import { useT } from "~/i18n";
import type { MessageKey } from "~/i18n/en";
import { cn } from "~/lib/utils";
import { setSidebarGroupOpen } from "~/state/prefs";
import { actions, useCanManageHost, useStore } from "~/state/store";
import { errorMessage, toast } from "~/state/toast";
import { FolderBrowser } from "../FolderBrowser";
import { Button } from "../ui/button";
import { Tip } from "../ui/overlay";
import { FilterMenu } from "./FilterMenu";
import type { HeadingId, RowStatus } from "./sidebarModel";
import { StatusDot } from "./StatusDot";

const HEADINGS: Record<HeadingId, MessageKey> = {
  swarms: "swarm.section",
  pinned: "thread.pinned",
  projects: "sidebar.projects",
  quick: "sidebar.quickChats",
  older: "sidebar.olderProjects",
  missing: "sidebar.missingFolders",
  archived: "sidebar.archived",
};

const textRow =
  "relative flex h-8 w-full items-center rounded-lg pe-2 text-start text-sm text-placeholder outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none";

export const HeadingRow = memo(function HeadingRow({ heading, count, open, status }: { heading: HeadingId; count: number; open: boolean; status: RowStatus | null }) {
  const t = useT();
  const label = heading === "archived" ? `${t(HEADINGS.archived)} (${count})` : t(HEADINGS[heading], { n: count });
  return (
    <div className="group/heading flex h-8 items-center pe-1 text-xs text-muted-foreground">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setSidebarGroupOpen(heading, !open)}
        className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-lg ps-2 text-start outline-none hover:text-secondary-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="truncate">{label}</span>
        <ChevronRightIcon
          className={cn(
            "size-3 shrink-0 transition-[rotate,opacity] duration-150 motion-reduce:transition-none",
            open && "rotate-90 opacity-0 group-hover/heading:opacity-100 group-has-[:focus-visible]/heading:opacity-100 pointer-coarse:opacity-100",
          )}
        />
        {status ? <StatusDot status={status} /> : null}
      </button>
      {heading === "projects" ? (
        <>
          <AddProjectButton />
          <FilterMenu />
        </>
      ) : heading === "quick" ? (
        <NewQuickChatButton />
      ) : null}
    </div>
  );
});

/** A heading's button, in sight while the pointer or the keyboard is in the sidebar's list. */
const headingAction =
  "opacity-0 group-hover/sidebar:opacity-100 group-has-[:focus-visible]/heading:opacity-100 pointer-coarse:opacity-100";

function NewQuickChatButton() {
  const t = useT();
  const label = t("sidebar.newThreadIn", { name: t("sidebar.quickChats") });
  return (
    <Tip label={label}>
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label={label}
        className={headingAction}
        onClick={() => actions.navigate({ view: "new", projectPath: null, agentId: null })}
      >
        <PlusIcon />
      </Button>
    </Tip>
  );
}

function AddProjectButton() {
  const t = useT();
  const allowed = useCanManageHost();
  const [open, setOpen] = useState(false);
  if (!allowed) return null;
  const add = async (path: string) => {
    setOpen(false);
    try {
      const project = await actions.addProject(path);
      actions.toggleProject(project.path, true);
      actions.navigate({ view: "new", projectPath: project.path, agentId: null });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };
  return (
    <>
      <Tip label={t("sidebar.addProject")}>
        <Button size="icon-xs" variant="ghost-muted" aria-label={t("sidebar.addProject")} className={headingAction} onClick={() => setOpen(true)}>
          <FolderPlusIcon />
        </Button>
      </Tip>
      <FolderBrowser open={open} onOpenChange={setOpen} onChoose={(path) => void add(path)} />
    </>
  );
}

export const MoreRow = memo(function MoreRow({ path, step, onMore }: { path: string; step: number; onMore: (path: string, step: number) => void }) {
  const t = useT();
  return (
    <button type="button" onClick={() => onMore(path, step)} className={cn(textRow, "ps-[30px]")}>
      {step > 0 ? t("sidebar.showMore", { n: step }) : t("sidebar.showLess")}
    </button>
  );
});

export const SubgroupRow = memo(function SubgroupRow({ group, count, open }: { group: string; count: number; open: boolean }) {
  const t = useT();
  return (
    <button type="button" aria-expanded={open} onClick={() => setSidebarGroupOpen(group, !open)} className={cn(textRow, "ps-[30px]")}>
      <ChevronRightIcon className={cn("absolute start-1 size-3.5 transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90")} />
      <span className="truncate">{t("sidebar.automated", { n: count })}</span>
    </button>
  );
});

export function LoadAllRow() {
  const t = useT();
  const loading = useStore((s) => s.loadingMore);
  return (
    <button type="button" disabled={loading} onClick={() => void actions.loadMoreThreads()} className={cn(textRow, "ps-2")}>
      {loading ? t("common.loading") : t("sidebar.loadOlder")}
    </button>
  );
}

const INDENTS = ["ps-2", "ps-[30px]", "ps-[46px]"] as const;

export function EmptyRow({ text, indent }: { text: MessageKey; indent: 0 | 1 | 2 }) {
  const t = useT();
  return <p className={cn("flex h-8 items-center truncate pe-2 text-sm text-muted-foreground", INDENTS[indent])}>{t(text)}</p>;
}
