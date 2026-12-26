import { ChevronDownIcon, MessageCircleQuestionIcon, Trash2Icon } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { create } from "zustand";
import { type MessageKey, useT } from "~/i18n";
import { type SideChat, sideChatList } from "~/lib/sideChats";
import { cn } from "~/lib/utils";
import { actions, useStore } from "~/state/store";
import { type Background, isAtWork, useSubagents, useThreadArtifacts } from "../drawer/home/hooks";
import { ArtifactRow, BackgroundTaskRow, HomeRow, SubagentRow } from "../drawer/home/rows";
import { Button } from "../ui/button";

const ARTIFACTS_SHOWN = 8;
const SIDE_CHATS_SHOWN = 4;

export type OverviewSection = "side" | "subagents" | "tasks" | "artifacts";

export const OVERVIEW_SECTIONS: Record<OverviewSection, MessageKey> = {
  side: "side.titles",
  subagents: "panel.subagents",
  tasks: "overview.tasks",
  artifacts: "panel.artifacts",
};

/** Which sections are folded open, for every conversation while the window lives. */
const useOpenSections = create<Record<OverviewSection, boolean>>(() => ({ side: true, subagents: false, tasks: false, artifacts: true }));

/** A 32px row whose icon and label line up with the card's headings. */
export const cardRow = "h-8 gap-[5px] px-2 text-secondary-foreground";

export interface SectionProps {
  threadId: string;
  background: Background;
}

/** The side chats of the conversation. Each opens where it was left. */
export function SideChatsSection({ threadId }: SectionProps) {
  const answers = useStore((s) => s.open[threadId]?.sideAnswers);
  const pending = useStore((s) => s.sideQuestions[threadId]);
  const chats = useMemo(() => sideChatList(answers ?? [], pending ?? []), [answers, pending]);
  return (
    <Section section="side" count={chats.length} first={SIDE_CHATS_SHOWN}>
      {(shown) => chats.slice(0, shown).map((chat) => <SideChatRow key={chat.id} threadId={threadId} chat={chat} />)}
    </Section>
  );
}

function SideChatRow({ threadId, chat }: { threadId: string; chat: SideChat }) {
  const t = useT();
  return (
    <div className="group/chat relative">
      <HomeRow
        icon={chat.running ? "running" : MessageCircleQuestionIcon}
        label={chat.title}
        title={chat.title}
        className={cn(cardRow, "pe-12")}
        onClick={() => actions.openSideChat(threadId, chat.id)}
      />
      <span aria-hidden className="pointer-events-none absolute inset-y-0 end-2 flex items-center text-xs text-muted-foreground group-focus-within/chat:hidden group-hover/chat:hidden pointer-coarse:hidden">
        {t("side.open")}
      </span>
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label={`${t("side.delete")}: ${chat.title}`}
        title={t("side.delete")}
        onClick={() => actions.deleteSideChat(threadId, chat.id)}
        className="absolute end-1 top-1 opacity-0 group-focus-within/chat:opacity-100 group-hover/chat:opacity-100 pointer-coarse:opacity-100"
      >
        <Trash2Icon />
      </Button>
    </div>
  );
}

export function SubagentsSection({ threadId, background: { working } }: SectionProps) {
  const subagents = useSubagents(threadId, working);
  return (
    <Section section="subagents" count={subagents.length} first={subagents.filter((thread) => isAtWork(thread, working)).length}>
      {(shown) => subagents.slice(0, shown).map((thread) => <SubagentRow key={thread.id} thread={thread} working={isAtWork(thread, working)} className={cardRow} />)}
    </Section>
  );
}

export function TasksSection({ background: { tasks, error, refresh } }: SectionProps) {
  return (
    <Section section="tasks" count={tasks?.length ?? 0} first={tasks?.filter((task) => task.status === "running").length ?? 0} error={error} onRetry={refresh}>
      {(shown) => tasks?.slice(0, shown).map((task) => <BackgroundTaskRow key={task.id} task={task} className={cardRow} />)}
    </Section>
  );
}

export function ArtifactsSection({ threadId }: SectionProps) {
  const { artifacts, error, refresh } = useThreadArtifacts(threadId);
  return (
    <Section section="artifacts" count={artifacts?.length ?? 0} first={ARTIFACTS_SHOWN} error={error} onRetry={refresh}>
      {(shown) => artifacts?.slice(0, shown).map((artifact) => <ArtifactRow key={artifact.relPath} artifact={artifact} className={cardRow} />)}
    </Section>
  );
}

function Section({
  section,
  count,
  first,
  error,
  onRetry,
  children,
}: {
  section: OverviewSection;
  count: number;
  /** How many rows show at once: what is going on now. The others wait behind a click. */
  first: number;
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
          {children(all ? count : first)}
          {count > first ? (
            <button
              type="button"
              onClick={() => setAll(!all)}
              className="flex h-6 w-full items-center rounded-md px-2 text-start text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              {all ? t("sidebar.showLess") : t("sidebar.showMore", { n: count - first })}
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
