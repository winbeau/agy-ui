import { useId, useMemo, useState } from "react";
import type { SwarmMember, SwarmSnapshot } from "~/api/types";
import { useT } from "~/i18n";
import { primaryThreadId } from "~/lib/primaryAgent";
import { memberState, swarmPlan } from "~/lib/swarm";
import { cn } from "~/lib/utils";
import { isCoordinator, issueOf, memberSections, taskTitle } from "./overviewModel";
import { BeeTile, Chevron, ISSUE_TEXT, PAGE, SectionLabel } from "./parts";
import { plainLine, postLine, shortModel } from "./postText";
import { quietFor } from "./quietFor";

interface RowProps {
  task: string;
  live: boolean;
  needsYou: boolean;
  current: boolean;
  onOpen: (name: string) => void;
}

export function Members({
  board,
  threadId,
  live,
  now,
  needsYou,
  onOpen,
}: {
  board: SwarmSnapshot;
  threadId: string;
  live: boolean;
  now: number;
  needsYou: boolean;
  onOpen: (name: string) => void;
}) {
  const t = useT();
  const tasks = useMemo(() => swarmPlan(board).tasks, [board]);
  const { coordinator, active, standingBy, retired } = useMemo(() => memberSections(board.members), [board.members]);
  const [showRetired, setShowRetired] = useState(false);
  const retiredId = useId();
  const quiet = live ? null : quietFor(board.updatedAt, t, now);
  const row = (member: SwarmMember) => (
    <MemberRow
      key={member.name}
      member={member}
      task={plainLine(taskTitle(member, tasks))}
      live={live}
      needsYou={needsYou && isCoordinator(member)}
      current={!!member.conversationId && primaryThreadId(member.conversationId) === threadId}
      onOpen={onOpen}
    />
  );
  return (
    <div className={cn(PAGE, "pt-2 pb-8")}>
      {quiet ? <p className="pt-2 pb-1 text-xs text-muted-foreground">{t("swarm.stateNote", { time: quiet })}</p> : null}
      {coordinator ? row(coordinator) : null}
      {active.map(row)}
      {standingBy.length > 0 ? (
        <section className="mt-3.5">
          <h3 className="pb-1">
            <SectionLabel count={standingBy.length}>{t("swarm.standingBy")}</SectionLabel>
          </h3>
          {standingBy.map(row)}
        </section>
      ) : null}
      {retired.length > 0 ? (
        <section className="mt-2.5 border-t pt-2">
          <button
            type="button"
            aria-expanded={showRetired}
            aria-controls={retiredId}
            onClick={() => setShowRetired(!showRetired)}
            className="flex min-h-7 w-full items-center justify-between rounded-md outline-none hover:opacity-75 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <SectionLabel count={retired.length}>{t("swarm.retired")}</SectionLabel>
            <Chevron to={showRetired ? "up" : "down"} />
          </button>
          {showRetired ? <div id={retiredId}>{retired.map(row)}</div> : null}
        </section>
      ) : null}
    </div>
  );
}

function MemberRow({ member, task, live, needsYou, current, onOpen }: RowProps & { member: SwarmMember }) {
  const t = useT();
  const details = useId();
  const issue = member.killed ? null : issueOf(member);
  const working = memberState(member) === "working";
  const coordinator = isCoordinator(member);
  const model = member.appliedModel ?? member.model ?? member.desiredModel;
  const meta = [model ? shortModel(model) : null, member.lastPost ? `#${member.lastPost.seq}` : null].filter(Boolean).join(" · ");
  const post = member.lastPost ? postLine(member.lastPost.text) : null;

  const status = needsYou
    ? { text: t("swarm.needsYou"), className: "font-medium text-warning" }
    : issue
      ? { text: t(issue === "stuck" ? "swarm.stuck" : "swarm.error"), className: "font-medium text-error" }
      : working
        ? { text: t("swarm.state.working"), className: "font-medium text-info" }
        : { text: coordinator ? t("swarm.coordinator") : task, className: "text-muted-foreground" };
  /** A member at work or in trouble shows its task on a line of its own, below its state. */
  const taskLine = !coordinator && (issue || working) ? task : null;
  const doing = working ? (member.activity?.compacting ? t("compaction.running") : member.activity?.text) : null;
  const line = issue ? (member.activity?.issueText ?? t(ISSUE_TEXT[issue].line)) : doing || post;

  const className = "-mx-2.5 mt-0.5 grid w-[calc(100%+1.25rem)] grid-cols-[3.125rem_minmax(0,1fr)] gap-x-3 rounded-[10px] p-2.5 text-start";
  const content = (
    <>
      <BeeTile name={member.name} crown={coordinator} mood={member.killed ? "retired" : issue || working || needsYou ? "awake" : "asleep"} size="member" />
      <span id={details} className="flex min-w-0 flex-col">
        <span className="flex min-h-5.5 min-w-0 items-center gap-2">
          <span className="max-w-[60%] shrink-0 truncate text-[0.8125rem] font-semibold">@{member.name}</span>
          {status.text ? <span className={cn("min-w-0 truncate text-xs", status.className)}>{status.text}</span> : null}
          {current ? <span className="shrink-0 rounded-full bg-secondary px-1.5 text-2xs text-secondary-foreground">{t("swarm.current")}</span> : null}
          {meta ? <span className="ms-auto shrink-0 font-mono text-2xs whitespace-nowrap tabular-nums text-muted-foreground/80">{meta}</span> : null}
        </span>
        {taskLine ? <span className="mt-px truncate text-xs text-muted-foreground">{taskLine}</span> : null}
        {line ? (
          <span title={line} className={cn("mt-0.5 truncate text-[0.8125rem] leading-[1.5]", issue || working ? "text-secondary-foreground" : "text-muted-foreground")}>
            <span className={cn(live && !issue && doing && "live-tool-shine")}>{line}</span>
          </span>
        ) : null}
      </span>
    </>
  );
  if (current || !member.conversationId) return <div className={className}>{content}</div>;
  return (
    <button
      type="button"
      aria-label={t("swarm.openMember", { name: member.name })}
      aria-describedby={details}
      onClick={() => onOpen(member.name)}
      className={cn(className, "outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")}
    >
      {content}
    </button>
  );
}
