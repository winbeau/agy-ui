import { CheckIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { MessageKey } from "~/i18n";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { Markdown } from "../../chat/Markdown";
import { BEE_HEIGHT, BEE_WIDTH, beeImage, type BeeMood } from "./bee";
import { mayExceed, nameHue, startOf } from "./boardRules";
import { Clamp } from "./Clamp";
import type { Issue, SwarmTask, TaskState } from "./overviewModel";

/** The column the app centres its swarm pages in. */
export const PAGE = "mx-auto w-full max-w-[49.75rem] px-4.5";
export const CARD = "border border-border bg-card";

export function LiveDot({ live }: { live: boolean }) {
  return (
    <span aria-hidden className="relative flex size-1.5 shrink-0">
      {live ? <span className="absolute inset-0 rounded-full bg-success opacity-50 [animation-duration:2.4s] motion-safe:animate-ping" /> : null}
      <span className={cn("relative size-1.5 rounded-full", live ? "bg-success" : "bg-muted-foreground/40")} />
    </span>
  );
}

export function Bee({ name, crown, mood, scale }: { name: string; crown?: boolean; mood?: BeeMood; scale: number }) {
  return <img src={beeImage(name, { mood, crown })} alt="" draggable={false} width={BEE_WIDTH * scale} height={BEE_HEIGHT * scale} className="shrink-0 [image-rendering:pixelated]" />;
}

const TILES = {
  message: { className: "h-7 w-8 rounded-lg", scale: 1.5 },
  member: { className: "h-11 w-12.5 rounded-[10px]", scale: 2.5 },
  crew: { className: "size-11 rounded-lg", scale: 2 },
  lead: { className: "size-18 rounded-[10px]", scale: 4 },
};

/** A bee on a tint of its own colour, mixed with the paper so that it suits both themes. */
export function BeeTile({ name, crown = false, mood, size }: { name: string; crown?: boolean; mood?: BeeMood; size: keyof typeof TILES }) {
  const { className, scale } = TILES[size];
  return (
    <span
      aria-hidden
      style={crown ? undefined : { backgroundColor: `color-mix(in oklab, hsl(${nameHue(name)} 75% 60%) 22%, var(--background))` }}
      className={cn("flex shrink-0 items-center justify-center shadow-[inset_0_0_0_1px_var(--border)]", crown && "bg-zinc-900", mood === "retired" && "opacity-70", className)}
    >
      <Bee name={name} crown={crown} mood={mood} scale={scale} />
    </span>
  );
}

export function MemberChip({ name, onOpen }: { name: string; onOpen: (name: string) => void }) {
  const t = useT();
  return (
    <button
      type="button"
      title={`@${name}`}
      aria-label={t("swarm.openMember", { name })}
      onClick={() => onOpen(name)}
      className="inline-flex h-5.5 max-w-40 shrink-0 items-center gap-1 rounded-full bg-secondary ps-0.75 pe-2 text-2xs font-medium text-secondary-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Bee name={name} scale={1.5} />
      <span className="truncate">{name}</span>
    </button>
  );
}

const TASK_LABEL: Record<TaskState, MessageKey> = {
  blocked: "swarm.status.blocked",
  active: "swarm.moving",
  review: "swarm.inReview",
  queued: "swarm.queued",
  stopped: "swarm.state.stopped",
  done: "swarm.doneLabel",
};

/** Amber ring: in trouble. Blue arc: moving. Dashes: not started. Check: done. Square: stopped. */
export function TaskMark({ state, live, className }: { state: TaskState; live: boolean; className?: string }) {
  const t = useT();
  return (
    <span
      role="img"
      aria-label={t(TASK_LABEL[state])}
      className={cn(
        "flex size-3.5 shrink-0 items-center justify-center rounded-full",
        state === "blocked" && "border-2 border-warning",
        (state === "active" || state === "review") && "border-2 border-info border-r-transparent",
        (state === "active" || state === "review") && live && "[animation-duration:1.2s] motion-safe:animate-spin",
        state === "queued" && "border-[1.5px] border-dashed border-muted-foreground/60",
        state === "done" && "bg-success/22 text-success",
        state === "stopped" && "bg-muted-foreground/20",
        className,
      )}
    >
      {state === "done" ? <CheckIcon strokeWidth={3.5} className="size-2.25" /> : state === "stopped" ? <span className="size-1.25 rounded-[1px] bg-muted-foreground" /> : null}
    </span>
  );
}

export function ReviewPill() {
  const t = useT();
  return <span className="inline-flex h-4.75 shrink-0 items-center rounded-full bg-info/12 px-1.5 text-2xs font-medium text-info">{t("swarm.inReview")}</span>;
}

/** The words for what stops a member: a headline, a line below it, and one line for a task. */
export const ISSUE_TEXT: Record<Issue, { title: MessageKey; line: MessageKey }> = {
  stuck: { title: "swarm.looksStuck", line: "swarm.noProgress" },
  error: { title: "swarm.hitError", line: "swarm.lastStepFailed" },
  quota: { title: "swarm.outOfQuota", line: "swarm.lastStepFailed" },
};

export function useTaskNote() {
  const t = useT();
  return (task: SwarmTask) => {
    if (task.issue === "stuck") return t("swarm.stuckDetail");
    if (task.issue === "quota" && !task.issueText) return t("swarm.outOfQuota", { name: task.member });
    if (task.issue) return task.issueText ? t("swarm.errorDetail", { text: task.issueText }) : t("swarm.lastStepFailed");
    return task.compacting ? t("compaction.running") : task.note;
  };
}

const TURNS = { right: "-rotate-45", down: "-translate-y-0.5 rotate-45", up: "translate-y-0.5 -rotate-135" };

export function Chevron({ to }: { to: keyof typeof TURNS }) {
  return <span aria-hidden className={cn("mx-0.5 size-1.75 shrink-0 border-r-[1.5px] border-b-[1.5px] border-muted-foreground transition-transform", TURNS[to])} />;
}

export function SectionLabel({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <span className="flex items-center gap-1.5 text-2xs font-semibold tracking-[0.04em] text-muted-foreground uppercase">
      {children}
      {count === undefined ? null : <span className="font-medium tabular-nums opacity-80">{count}</span>}
    </span>
  );
}

const LINE_REM = 1.26;

/** Markdown at the board's size that folds past a number of lines. */
export function Prose({ text, lines, className, onToggle }: { text: string; lines: number; className?: string; onToggle?: () => void }) {
  const start = startOf(text, lines);
  const body = (shown: string) => (
    <div className={cn("min-w-0 text-[0.8125rem] leading-[1.55] [--chat-font-size:0.8125rem]", className)}>
      <Markdown text={shown} />
    </div>
  );
  return (
    <Clamp heightRem={lines * LINE_REM} suspect={mayExceed(text, lines)} part={start === null ? undefined : body(start)} onToggle={onToggle}>
      {body(text)}
    </Clamp>
  );
}
