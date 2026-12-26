import { ChevronDownIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { create } from "zustand";
import { type MessageKey, useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { useBackgroundTasks, useSubagents, useThreadArtifacts } from "../drawer/home/hooks";
import { ArtifactRow, BackgroundTaskRow, SubagentRow } from "../drawer/home/rows";

const ROWS_SHOWN = 8;

export type OverviewSection = "subagents" | "tasks" | "artifacts";

export const OVERVIEW_SECTIONS: Record<OverviewSection, MessageKey> = {
  subagents: "panel.subagents",
  tasks: "overview.tasks",
  artifacts: "panel.artifacts",
};

/** Which sections are folded open, for every conversation while the window lives. */
const useOpenSections = create<Record<OverviewSection, boolean>>(() => ({ subagents: false, tasks: false, artifacts: true }));

/** A 32px row whose icon and label line up with the card's headings. */
export const cardRow = "h-8 gap-[5px] px-2 text-secondary-foreground";

export function SubagentsSection({ threadId }: { threadId: string }) {
  const subagents = useSubagents(threadId);
  return (
    <Section section="subagents" count={subagents.length}>
      {(shown) => subagents.slice(0, shown).map((thread) => <SubagentRow key={thread.id} thread={thread} className={cardRow} />)}
    </Section>
  );
}

export function TasksSection({ threadId }: { threadId: string }) {
  const { tasks, error, refresh } = useBackgroundTasks(threadId);
  return (
    <Section section="tasks" count={tasks?.length ?? 0} error={error} onRetry={refresh}>
      {(shown) => tasks?.slice(0, shown).map((task) => <BackgroundTaskRow key={task.id} task={task} className={cardRow} />)}
    </Section>
  );
}

export function ArtifactsSection({ threadId }: { threadId: string }) {
  const { artifacts, error, refresh } = useThreadArtifacts(threadId);
  return (
    <Section section="artifacts" count={artifacts?.length ?? 0} error={error} onRetry={refresh}>
      {(shown) => artifacts?.slice(0, shown).map((artifact) => <ArtifactRow key={artifact.relPath} artifact={artifact} className={cardRow} />)}
    </Section>
  );
}

function Section({
  section,
  count,
  error,
  onRetry,
  children,
}: {
  section: OverviewSection;
  count: number;
  error?: string | null;
  onRetry?: () => void;
  children: (shown: number) => ReactNode;
}) {
  const t = useT();
  const open = useOpenSections((s) => s[section]);
  const [all, setAll] = useState(false);
  if (count === 0 && !error) return null;
  const label = t(OVERVIEW_SECTIONS[section]);
  return (
    <section aria-label={label} className="relative py-1 before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-border">
      {count > 0 ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => useOpenSections.setState({ [section]: !open })}
          className={cn(
            "flex h-6 w-full items-center gap-2 px-3 text-start text-xs outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            open ? "text-foreground" : "text-muted-foreground",
          )}
        >
          <span className="truncate">{label}</span>
          <span className={cn("shrink-0 rounded-full px-1 text-3xs leading-[13px] tabular-nums", open ? "bg-secondary" : "bg-muted")}>{count}</span>
          {open ? <ChevronDownIcon className="size-3 shrink-0 text-secondary-foreground" /> : null}
        </button>
      ) : (
        <SectionError label={label} error={error!} onRetry={onRetry} />
      )}
      {open && count > 0 ? (
        <div className="px-1">
          {children(all ? count : ROWS_SHOWN)}
          {count > ROWS_SHOWN ? (
            <button
              type="button"
              onClick={() => setAll(!all)}
              className="flex h-6 w-full items-center rounded-md px-2 text-start text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              {all ? t("sidebar.showLess") : t("sidebar.showMore", { n: count - ROWS_SHOWN })}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function SectionError({ label, error, onRetry }: { label: string; error: string; onRetry?: () => void }) {
  const t = useT();
  return (
    <div role="alert" title={error} className="flex h-6 items-center gap-2 px-3 text-xs text-muted-foreground">
      <span className="shrink-0">{label}</span>
      <span className="min-w-0 flex-1 truncate text-error-foreground">{error}</span>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="shrink-0 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {t("common.retry")}
        </button>
      ) : null}
    </div>
  );
}
