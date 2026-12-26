import { useMemo, useState } from "react";
import type { SwarmMember, SwarmSnapshot } from "~/api/types";
import { useT } from "~/i18n";
import { memberState } from "~/lib/swarm";
import { cn } from "~/lib/utils";
import { type AlertCard, type CardState, issueOf, memberSections, type SwarmOverview, type SwarmTask, type TaskState, type ThreadCard } from "./overviewModel";
import { BeeTile, CARD, Chevron, ISSUE_TEXT, MemberChip, PAGE, Prose, ReviewPill, SectionLabel, TaskMark, useTaskNote } from "./parts";
import { postLine } from "./postText";
import { quietFor } from "./quietFor";
import { useViewState } from "./viewMemory";

const GOAL_LINES = 6;
const RUNNING_ROWS = 8;
const CREW = 6;

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function Overview({ board, model, live, now, onOpen }: { board: SwarmSnapshot; model: SwarmOverview; live: boolean; now: number; onOpen: (name: string) => void }) {
  const t = useT();
  const [choice, setChoice] = useViewState(board.sessionId, "threads");
  const { goal, running, cards, tasks } = model;
  const quiet = live ? null : quietFor(board.updatedAt, t, now);

  /** Threads in trouble open by themselves; what the reader chose stays. */
  const isOpen = (card: ThreadCard) => choice[card.id] ?? card.state === "stuck";
  const foldable = cards.filter((card): card is ThreadCard => card.kind === "thread" && card.tasks.length > 0);
  const allOpen = foldable.length > 0 && foldable.every(isOpen);
  const toggleAll = () => setChoice(Object.fromEntries(foldable.map((card) => [card.id, !allOpen])));

  return (
    <div className={cn(PAGE, "flex flex-col gap-3 pt-4 pb-8")}>
      {quiet ? <p className="text-xs text-muted-foreground">{t("swarm.stateNote", { time: quiet })}</p> : null}

      {goal ? (
        <section className={cn(CARD, "rounded-xl px-3.5 py-3")}>
          <SectionLabel>{t("swarm.goal")}</SectionLabel>
          {goal.title ? <h3 className="mt-0.75 text-[0.9375rem] leading-[1.35] font-semibold break-words">{goal.title}</h3> : null}
          {goal.line ? (
            <div className="mt-0.75">
              <Prose text={goal.line} lines={GOAL_LINES} className="text-muted-foreground" />
            </div>
          ) : null}
        </section>
      ) : null}

      {running.length > 0 ? <Running tasks={running} live={live} onOpen={onOpen} /> : null}

      {tasks.length > 0 ? <Progress model={model} openThreads={cards.filter((card) => card.state !== "done").length} allOpen={allOpen} onToggle={foldable.length > 0 ? toggleAll : undefined} /> : null}

      {!goal && board.groups.length === 0 ? <p className="py-2 text-center text-[0.8125rem] text-muted-foreground">{t("swarm.noPlan")}</p> : null}

      {cards.length > 0 ? (
        <section className="mt-1 flex flex-col gap-5">
          <h3 className="-mb-3 flex min-h-7 items-center text-[0.8125rem] font-semibold">{t("swarm.threads")}</h3>
          {cards.map((card) =>
            card.kind === "alerts" ? (
              <Alerts key={card.id} card={card} onOpen={onOpen} />
            ) : (
              <Thread key={card.id} card={card} live={live} open={isOpen(card)} onToggle={() => setChoice({ ...choice, [card.id]: !isOpen(card) })} onOpen={onOpen} />
            ),
          )}
        </section>
      ) : null}

      <Team members={board.members} live={live} needsYou={model.needs.length > 0} onOpen={onOpen} />
    </div>
  );
}

function Running({ tasks, live, onOpen }: { tasks: SwarmTask[]; live: boolean; onOpen: (name: string) => void }) {
  const t = useT();
  const noteOf = useTaskNote();
  const [all, setAll] = useState(false);
  const shown = all ? tasks : tasks.slice(0, RUNNING_ROWS);
  return (
    <section className={cn(CARD, "rounded-xl px-3.5 py-3")}>
      <h3 className="flex items-center gap-2 text-[0.8125rem] font-semibold">
        <span aria-hidden className="size-2 shrink-0 rounded-full bg-info ring-3 ring-info/20" />
        {t("swarm.running")}
        <span className="text-xs font-normal tabular-nums text-muted-foreground">{tasks.length}</span>
      </h3>
      <ul className="mt-2.5 flex flex-col">
        {shown.map((task) => {
          const note = noteOf(task);
          return (
            <li key={task.member} className="flex min-w-0 items-start gap-2.25 border-t py-2">
              <TaskMark state={task.state} live={live} className="mt-1" />
              <div className="min-w-0 flex-1">
                <div className="flex min-h-5.5 min-w-0 items-center gap-1.5">
                  <span title={task.title} className="min-w-0 flex-1 truncate text-[0.8125rem] font-semibold">
                    {task.title}
                  </span>
                  {task.state === "review" ? <ReviewPill /> : null}
                  <MemberChip name={task.member} onOpen={onOpen} />
                </div>
                {note ? (
                  <p title={note} className="mt-0.5 truncate text-xs leading-[1.4] text-muted-foreground">
                    <span className={cn(live && task.state === "active" && "live-tool-shine")}>{note}</span>
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {tasks.length > RUNNING_ROWS ? (
        <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className={cn("-ms-2 h-6 rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground", FOCUS)}>
          {all ? t("sidebar.showLess") : t("sidebar.showMore", { n: tasks.length - RUNNING_ROWS })}
        </button>
      ) : null}
    </section>
  );
}

function Progress({ model, openThreads, allOpen, onToggle }: { model: SwarmOverview; openThreads: number; allOpen: boolean; onToggle?: () => void }) {
  const t = useT();
  const { counts, tasks, needs, stuck } = model;
  const total = tasks.length;
  /** The sentence is translated as a whole; only its numbers stand out. */
  const words = t("swarm.tasksDone", { done: counts.done, total }).split(/(\d+(?:\s*(?:of|\/)\s*\d+)?)/);
  const chips = [
    { n: needs.length, label: t("swarm.needCount", { n: needs.length }), className: "font-medium text-warning" },
    { n: stuck.length, label: t("swarm.stuckCount", { n: stuck.length }), className: "font-medium text-error" },
    { n: counts.review, label: t("swarm.reviewCount", { n: counts.review }), className: "text-info" },
  ].filter((chip) => chip.n > 0);
  return (
    <section className={cn(CARD, "flex items-center gap-2.25 rounded-[10px] px-3 py-2.25 text-[0.8125rem]")}>
      <Donut counts={counts} total={total} />
      <span className="shrink-0 whitespace-nowrap tabular-nums text-secondary-foreground">
        {words.map((word, index) => (index % 2 ? <b key={index} className="font-semibold text-foreground">{word}</b> : word))}
        {counts.stopped > 0 ? ` · ${t("swarm.stoppedCount", { n: counts.stopped })}` : null}
      </span>
      <span className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-0.5 text-xs">
        {chips.map((chip) => (
          <span key={chip.className} className={cn("inline-flex items-center gap-1.25 whitespace-nowrap tabular-nums", chip.className)}>
            <span aria-hidden className="size-1.5 rounded-full bg-current" />
            {chip.label}
          </span>
        ))}
        {openThreads > 0 || onToggle ? (
          <button
            type="button"
            aria-expanded={allOpen}
            disabled={!onToggle}
            onClick={onToggle}
            className={cn("inline-flex h-5 items-center gap-2 rounded-sm whitespace-nowrap tabular-nums text-muted-foreground enabled:hover:text-foreground", FOCUS)}
          >
            {openThreads > 0 ? t("swarm.threadsOpen", { n: openThreads }) : t("swarm.threads")}
            {onToggle ? <Chevron to={allOpen ? "up" : "down"} /> : null}
          </button>
        ) : null}
      </span>
    </section>
  );
}

const DONUT: { states: TaskState[]; className: string }[] = [
  { states: ["done"], className: "stroke-success" },
  { states: ["active", "review"], className: "stroke-info" },
  { states: ["blocked"], className: "stroke-warning" },
];

function Donut({ counts, total }: { counts: SwarmOverview["counts"]; total: number }) {
  if (counts.done === total) return <TaskMark state="done" live={false} className="size-4.5" />;
  let start = 0;
  return (
    <svg aria-hidden viewBox="0 0 18 18" className="size-4.5 shrink-0 -rotate-90 fill-none stroke-[2.2]">
      <circle cx="9" cy="9" r="7" className="stroke-secondary" />
      {DONUT.map(({ states, className }) => {
        const share = states.reduce((sum, state) => sum + counts[state], 0) / total;
        const turn = start * 360;
        start += share;
        return share > 0 ? <circle key={className} cx="9" cy="9" r="7" pathLength={1} strokeDasharray={`${share} 1`} transform={`rotate(${turn} 9 9)`} className={className} /> : null;
      })}
    </svg>
  );
}

const CARD_LOOK: Record<CardState, { border: string; dot: string; word: string; label: Parameters<ReturnType<typeof useT>>[0] }> = {
  needs: { border: "border-warning/40", dot: "bg-warning", word: "text-warning", label: "swarm.needsYou" },
  stuck: { border: "border-error/35", dot: "bg-error", word: "text-error", label: "swarm.stuck" },
  moving: { border: "", dot: "bg-info", word: "text-muted-foreground", label: "swarm.moving" },
  review: { border: "", dot: "bg-info", word: "text-muted-foreground", label: "swarm.inReview" },
  queued: { border: "", dot: "bg-muted-foreground/50", word: "text-muted-foreground", label: "swarm.queued" },
  done: { border: "bg-transparent", dot: "bg-success", word: "text-muted-foreground", label: "swarm.doneLabel" },
};

const BAR: { states: TaskState[]; className: string }[] = [
  { states: ["done"], className: "bg-success" },
  { states: ["active", "review"], className: "bg-info" },
  { states: ["blocked"], className: "bg-warning" },
  { states: ["queued", "stopped"], className: "bg-muted-foreground/40" },
];

function MiniBar({ tasks }: { tasks: SwarmTask[] }) {
  return (
    <span aria-hidden className="flex h-1 w-6.5 gap-px overflow-hidden rounded-full bg-secondary">
      {BAR.map(({ states, className }) => {
        const count = tasks.filter((task) => states.includes(task.state)).length;
        return count > 0 ? <span key={className} style={{ flexGrow: count }} className={className} /> : null;
      })}
    </span>
  );
}

function Thread({ card, live, open, onToggle, onOpen }: { card: ThreadCard; live: boolean; open: boolean; onToggle: () => void; onOpen: (name: string) => void }) {
  const t = useT();
  const look = CARD_LOOK[card.state ?? "queued"];
  const title = card.title ?? t("swarm.other");
  const label = card.state === null ? null : card.state === "done" && card.stopped > 0 ? t("swarm.stoppedCount", { n: card.stopped }) : t(look.label);
  const head = (
    <>
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", look.dot)} />
      <span className="flex min-w-0 flex-1 items-baseline gap-2">
        <span title={title} className="min-w-0 truncate text-sm font-semibold">
          {title}
        </span>
        {label ? <span className={cn("shrink-0 text-xs", look.word)}>{label}</span> : null}
      </span>
      {card.tasks.length > 0 ? (
        <span className="flex shrink-0 items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
          <MiniBar tasks={card.tasks} />
          {card.done}/{card.tasks.length}
          <Chevron to={open ? "down" : "right"} />
        </span>
      ) : null}
    </>
  );
  return (
    <section className={cn(CARD, "rounded-[10px] px-3 pt-2.5 pb-3", look.border)}>
      {card.tasks.length > 0 ? (
        <button type="button" aria-expanded={open} onClick={onToggle} className={cn("flex min-h-6.5 w-full min-w-0 items-center gap-2 rounded-md text-start", FOCUS)}>
          {head}
        </button>
      ) : (
        <div className="flex min-h-6.5 min-w-0 items-center gap-2">{head}</div>
      )}
      {card.goal ? <p className="ms-4 mt-0.5 text-[0.8125rem] break-words text-secondary-foreground">{card.goal}</p> : null}
      {open && card.tasks.length > 0 ? (
        <ul className="ms-4 mt-2.5 flex flex-col gap-1.5 border-t pt-2">
          {card.tasks.map((task) => (
            <li key={task.member} className="flex min-h-5.5 min-w-0 items-center gap-2 text-[0.8125rem]">
              <TaskMark state={task.state} live={live} />
              <span title={task.title} className={cn("min-w-0 flex-1 truncate", task.state === "done" || task.state === "stopped" ? "text-muted-foreground" : "text-secondary-foreground")}>
                {task.title}
              </span>
              {task.state === "review" ? <ReviewPill /> : null}
              <MemberChip name={task.member} onOpen={onOpen} />
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function Alerts({ card, onOpen }: { card: AlertCard; onOpen: (name: string) => void }) {
  const t = useT();
  const look = CARD_LOOK[card.state];
  const tint = card.state === "needs" ? "bg-warning/8 hover:bg-warning/14" : "bg-error/6 hover:bg-error/11";
  return (
    <section className={cn(CARD, "rounded-[10px] px-3 pt-2.5 pb-3", look.border)}>
      <div className="flex min-h-6.5 items-center gap-2">
        <span aria-hidden className={cn("size-2 shrink-0 rounded-full", look.dot)} />
        <h4 className="min-w-0 flex-1 truncate text-sm font-semibold">{t(look.label)}</h4>
        <span className="text-xs tabular-nums text-muted-foreground">{card.alerts.length}</span>
      </div>
      {card.alerts.map(({ member, issue }) => (
        <button key={member} type="button" onClick={() => onOpen(member)} className={cn("ms-4 mt-2.5 flex w-[calc(100%-1rem)] min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-2 text-start transition-colors", tint, FOCUS)}>
          <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", look.dot)} />
          <span className="min-w-0 flex-1">
            <span className="block text-[0.8125rem] font-semibold break-words">{issue === "asking" ? `@${member}` : t(ISSUE_TEXT[issue].title, { name: member })}</span>
            <span className="block text-xs text-muted-foreground">{t(issue === "asking" ? "status.awaiting_input" : ISSUE_TEXT[issue].line)}</span>
          </span>
        </button>
      ))}
    </section>
  );
}

function Team({ members, live, needsYou, onOpen }: { members: SwarmMember[]; live: boolean; needsYou: boolean; onOpen: (name: string) => void }) {
  const t = useT();
  const [all, setAll] = useState(false);
  const { coordinator, active, standingBy } = useMemo(() => memberSections(members), [members]);
  const crew = [...active, ...standingBy];
  const shown = all || crew.length <= CREW ? crew : crew.slice(0, CREW - 1);
  const doing = coordinator ? (coordinator.activity?.running && coordinator.activity.text) || (coordinator.lastPost ? postLine(coordinator.lastPost.text) : null) : null;
  if (!coordinator && crew.length === 0) return null;
  return (
    <section className="mt-2 flex flex-col gap-2">
      <h3 className="flex min-h-7 items-center text-[0.8125rem] font-semibold">{t("swarm.team")}</h3>
      {coordinator ? (
        <button type="button" aria-label={t("swarm.openMember", { name: coordinator.name })} onClick={() => onOpen(coordinator.name)} className={cn(CARD, "flex w-full min-w-0 items-center gap-3 rounded-[10px] p-2.5 text-start hover:bg-muted", FOCUS)}>
          <BeeTile name={coordinator.name} crown size="lead" />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{t("swarm.coordinator")}</span>
            {needsYou ? <span className="block text-xs font-medium text-warning">{t("swarm.needsYou")}</span> : null}
            {doing ? <span className="mt-0.5 block truncate text-[0.8125rem] text-muted-foreground">{doing}</span> : null}
          </span>
        </button>
      ) : null}
      {crew.length > 0 ? (
        <div className="mt-0.5 flex flex-wrap gap-2">
          {shown.map((member) => {
            const issue = issueOf(member);
            const working = memberState(member) === "working";
            return (
              <button key={member.name} type="button" title={`@${member.name}`} aria-label={t("swarm.openMember", { name: member.name })} onClick={() => onOpen(member.name)} className={cn("relative flex w-13 flex-col items-center gap-1 rounded-lg py-0.5 hover:brightness-[1.04]", FOCUS)}>
                <BeeTile name={member.name} mood={working || issue ? "awake" : "asleep"} size="crew" />
                {live && (issue || working) ? <span aria-hidden className={cn("absolute end-0 -top-0.5 size-2.5 rounded-full ring-2 ring-background", issue ? "bg-error" : "bg-success")} /> : null}
                <span className="w-full truncate text-center text-2xs text-muted-foreground">@{member.name}</span>
              </button>
            );
          })}
          {crew.length > CREW ? (
            <button type="button" aria-expanded={all} aria-label={all ? t("sidebar.showLess") : t("sidebar.showMore", { n: crew.length - shown.length })} onClick={() => setAll(!all)} className={cn("flex h-11 w-11 items-center justify-center rounded-lg bg-secondary text-xs font-medium text-secondary-foreground hover:text-foreground", FOCUS)}>
              {all ? "–" : `+${crew.length - shown.length}`}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
