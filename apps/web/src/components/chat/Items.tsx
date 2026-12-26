import {
  CheckIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CopyIcon,
  FileIcon,
  GitForkIcon,
  HistoryIcon,
  PencilIcon,
  ShieldIcon,
} from "lucide-react";
import { memo, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { NoticeLevel } from "~/api/bindings/NoticeLevel";
import type { ConfigOption, Item, ItemOf, PermissionOption } from "~/api/types";
import { htmlLangTag, type Translate, useLang, useT } from "~/i18n";
import { clockTime, formatCountdown, formatDuration, formatTokens, relativeToCwd, startTime } from "~/lib/format";
import { cn, copyText } from "~/lib/utils";
import { actions, useIsLocalDesktop, useStore } from "~/state/store";
import { FileMark } from "../drawer/review/FileMark";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger, Tip } from "../ui/overlay";
import { Kbd } from "../ui/primitives";
import { ChildOutcome, exitCodeOf } from "./ChildOutcome";
import { Markdown } from "./Markdown";
import { MessageText } from "./MessageText";
import { recordedLabel } from "./optionChoices";
import { QuestionCard, useQuestionTitle } from "./QuestionCard";
import { questionShortcutIndex } from "./questionShortcuts";
import { useThreadCwd, useTimelineNow, useUnobservedBefore } from "./threadContext";
import { useFindReveal } from "./threadFind";
import { diffStats, isEditSize } from "./diffLines";
import { DiffBlock, JsonBlock, MarkdownBlock, TerminalBlock, TextBlock } from "./ToolDetails";
import { WorkLogDetails, WorkLogRow } from "./WorkLog";
import { omittedBody, subagentActivity, subagentItems } from "./subagent";
import { ToolBodyLoader } from "./toolBody";
import { type TurnMeta, agoText, elapsed, followingTimes } from "./turnMeta";
import { isBare, splitSwarmHint, stepText, unwrapShell } from "./workSteps";

const COLLAPSE_HEIGHT_PX = 176;

function CollapsibleUserText({ itemId, threadId, text }: { itemId: string; threadId: string; text: string }) {
  const t = useT();
  const innerRef = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useFindReveal((id) => id === itemId, () => setExpanded(true));

  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const measure = () => setOverflowing(el.scrollHeight > COLLAPSE_HEIGHT_PX + 12);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text]);

  return (
    <>
      <div
        className={cn(
          overflowing &&
            !expanded &&
            "max-h-44 overflow-hidden [mask-image:linear-gradient(to_bottom,black_calc(100%-1.75rem),transparent)]",
        )}
      >
        <div ref={innerRef} data-find-text data-quote-source className="chat-prose text-sm leading-relaxed">
          <MessageText threadId={threadId} text={text} />
        </div>
      </div>
      {overflowing ? (
        <Button
          size="xs"
          variant="ghost-muted"
          aria-expanded={expanded}
          className="mt-1 -ms-1.5 h-6 text-xs"
          onClick={() => setExpanded((v) => !v)}
        >
          {expanded ? t("item.showLess") : t("item.showFull")}
        </Button>
      ) : null}
    </>
  );
}

export const UserMessage = memo(function UserMessage({
  item,
  threadId,
  onEdit,
  editLabel,
  onRewindFiles,
}: {
  item: ItemOf<"user_message">;
  threadId: string;
  onEdit?: () => void;
  editLabel?: string;
  onRewindFiles?: () => void;
}) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const editText = editLabel ?? t("history.rollback");
  const text = item.content.map((block) => (block.type === "text" ? block.text : "")).join("\n");
  const images = item.content.filter((block) => block.type === "image");
  const files = item.content.filter((block) => block.type === "file");
  return (
    <div className="group flex flex-col items-end gap-1">
      {images.length > 0 ? (
        <div className="flex max-w-[80%] flex-wrap justify-end gap-1.5">
          {images.map((image, index) => {
            if (image.type !== "image") return null;
            const uri = image.uri && /^(?:https?:|blob:|data:image\/)/i.test(image.uri) ? image.uri : undefined;
            const src = image.data ? `data:${image.mimeType};base64,${image.data}` : uri;
            if (!src) return null;
            return (
              <button
                key={index}
                type="button"
                aria-label={t("image.expand")}
                onClick={() => actions.openLightbox({ src, alt: t("item.image") })}
                className="cursor-zoom-in rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <img alt={t("item.image")} src={src} className="max-h-40 max-w-56 rounded-xl border object-cover" />
              </button>
            );
          })}
        </div>
      ) : null}
      {text || files.length > 0 ? (
        <div className="min-w-0 max-w-[80%] rounded-[20px] border border-card-border bg-card px-4 py-2.5 text-card-foreground shadow-[0_6px_24px_-6px_rgb(0_0_0/7%)]">
          {text ? <CollapsibleUserText itemId={item.id} threadId={threadId} text={text} /> : null}
          {files.length > 0 ? (
            <div className={cn("flex flex-wrap gap-1.5", text && "mt-2")}>
              {files.map((file, index) =>
                file.type === "file" ? (
                  <span key={index} className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                    <FileIcon className="size-3 shrink-0" />
                    <span className="truncate">{file.path}</span>
                  </span>
                ) : null,
              )}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="flex items-center gap-1.5 pe-1 text-xs tabular-nums text-muted-foreground opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100">
        <span>{clockTime(item.ts)}</span>
        <Button
          size="icon-xs"
          variant="ghost-muted"
          className="size-5"
          aria-label={t("common.copy")}
          onClick={() => {
            void copyText(text).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            });
          }}
        >
          {copied ? <CheckIcon className="size-3" /> : <CopyIcon className="size-3" />}
        </Button>
        {onRewindFiles ? (
          <Tip label={t("history.rewindFiles")}>
            <Button size="icon-xs" variant="ghost-muted" className="size-5" aria-label={t("history.rewindFiles")} onClick={onRewindFiles}>
              <HistoryIcon className="size-3" />
            </Button>
          </Tip>
        ) : null}
        {onEdit ? (
          <Tip label={editText}>
            <Button size="icon-xs" variant="ghost-muted" className="size-5" aria-label={editText} onClick={onEdit}>
              <PencilIcon className="size-3" />
            </Button>
          </Tip>
        ) : null}
      </div>
    </div>
  );
});

export const AgentMessage = memo(function AgentMessage({ item }: { item: ItemOf<"agent_message"> }) {
  const t = useT();
  // A streaming reply is parsed again on each delta; deferring lets React skip stale text when busy.
  const latest = useDeferredValue(item.text);
  const { text, hint } = splitSwarmHint(latest);
  return (
    <div data-find-text data-quote-source className="min-w-0 px-0.5 text-sm leading-relaxed text-foreground">
      {text ? <Markdown text={text} agentMessage streaming={item.streaming || latest !== item.text} /> : null}
      {hint ? (
        <button
          type="button"
          onClick={() => actions.openPanel({ kind: "swarm" })}
          className={cn("block cursor-pointer rounded-sm font-medium text-link outline-none hover:underline hover:underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring", text && "mt-3")}
        >
          {t("command.swarm")}
        </button>
      ) : null}
    </div>
  );
});

/** The newest heading of thinking that still streams, or its newest sentence when it has none. */
function latestThought(text: string) {
  const flat = (value: string) => value.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
  const heading = [...text.matchAll(/^[ \t]*\*\*(.+?)\*\*[ \t]*$/gm)].at(-1)?.[1];
  if (heading) return flat(heading);
  const paragraph = text.split(/\n\s*\n/).map(flat).filter(Boolean).at(-1) ?? "";
  let start = 0;
  let previous = 0;
  for (let index = 0; index < paragraph.length - 1; index += 1) {
    const char = paragraph[index]!;
    if ("。！？".includes(char) || (".!?".includes(char) && paragraph[index + 1] === " ")) {
      previous = start;
      start = index + 1;
    }
  }
  const last = paragraph.slice(start).trim();
  return start > 0 && last.length < 12 ? paragraph.slice(previous).trim() : last;
}

export const Reasoning = memo(function Reasoning({ item, durationMs = null, nested }: { item: ItemOf<"reasoning">; durationMs?: number | null; nested?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const detailsRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const hasText = item.text.trim() !== "";
  useLayoutEffect(() => {
    const details = detailsRef.current;
    if (details && item.streaming && following.current) details.scrollTop = details.scrollHeight;
  }, [item.text, item.streaming, open]);
  return (
    <WorkLogRow
      nested={nested}
      expanded={open && hasText}
      onToggle={
        hasText
          ? () => {
              following.current = true;
              setOpen(!open);
            }
          : undefined
      }
      label={
        item.streaming ? (
          <span className={cn(!nested && "live-tool-shine")}>{t("item.thinking")}</span>
        ) : durationMs !== null ? (
          t("item.thoughtFor", { duration: formatDuration(durationMs) })
        ) : (
          t("item.thought")
        )
      }
      detail={item.streaming && hasText && !open ? latestThought(item.text) : undefined}
    >
      {open && hasText ? (
        <WorkLogDetails
          ref={detailsRef}
          data-quote-source
          onScroll={(event) => {
            const details = event.currentTarget;
            following.current = details.scrollHeight - details.scrollTop - details.clientHeight < 24;
          }}
          className={cn("max-h-96 overflow-auto text-sm text-muted-foreground", nested ? "px-2" : "px-0.5")}
        >
          <Markdown text={item.text} />
        </WorkLogDetails>
      ) : null}
    </WorkLogRow>
  );
});

/** A file a step names; opens its preview where this device can read it. */
function StepFile({ path, name, marked, gone }: { path: string; name: string; marked: boolean; gone: boolean }) {
  const cwd = useThreadCwd();
  const local = useIsLocalDesktop();
  const relative = relativeToCwd(path, cwd);
  const outside = /^(?:[\\/]|[A-Za-z]:)/.test(relative);
  const content = marked ? (
    <>
      <FileMark path={path} />
      <span className="font-semibold">{name}</span>
    </>
  ) : (
    name
  );
  const className = "inline-flex items-center gap-0.5 align-bottom";
  if (gone || (outside ? !local : !cwd)) return <span title={path} className={className}>{content}</span>;
  return (
    <button
      type="button"
      title={path}
      onClick={(event) => {
        event.stopPropagation();
        actions.openPreviewDrawer(outside ? "" : cwd!, relative);
      }}
      className={cn(className, "cursor-pointer rounded-sm outline-none hover:text-foreground hover:underline hover:underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring")}
    >
      {content}
    </button>
  );
}

const NAME = "\u0000";

function StepLabel({ call, running }: { call: ItemOf<"tool_call">; running: boolean }) {
  const t = useT();
  const { key, name, path, more } = stepText(call, running);
  if (!key) return name;
  const [before, after] = t(key, { name: NAME }).split(NAME);
  return (
    <>
      {before}
      {path ? <StepFile path={path} name={name} marked={call.kind !== "read"} gone={key === "step.deleted"} /> : name}
      {more ? ` +${more}` : null}
      {after}
    </>
  );
}

export const ToolCallRow = memo(function ToolCallRow({ item, threadId, nested }: { item: ItemOf<"tool_call">; threadId: string; nested?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const unobservedBefore = useUnobservedBefore();
  const running = item.status === "in_progress" && item.ordinal > unobservedBefore;
  const failed = item.status === "failed";
  const exitCode = failed ? exitCodeOf(item) : null;
  const steps = useMemo(() => subagentItems(item), [item]);
  const activity = steps && !open && running ? subagentActivity(steps) : "";
  const omitted = !!omittedBody(item);
  const body = item.content.filter((block) => !isEditSize(block));
  /** The title and the link to a child already say what the call was asked and which session it opened. */
  const hasRaw = body.length > 0 || isBare(item) || item.kind === "mcp" ? item.input !== null || item.output !== null : item.output !== null && item.childThreadIds.length === 0;
  const expandable = body.length > 0 || hasRaw;
  const showsItself = body.some((block) => block.type === "terminal" || block.type === "diff");
  /** With nothing better to show, the raw input and output are the content. */
  const raw = hasRaw && !showsItself && !omitted ? (showRaw || body.length === 0 ? "open" : "closed") : null;
  const size = item.kind === "edit" ? diffStats(item.content) : null;
  return (
    <div>
      <WorkLogRow
        nested={nested}
        expanded={open}
        onToggle={expandable ? () => setOpen(!open) : undefined}
        label={
          <span title={item.title} className={cn(running && !nested && "live-tool-shine")}>
            {steps ? <span className="me-1.5 font-medium">{t("item.subagent")}</span> : null}
            <StepLabel call={item} running={running} />
            {size && size.additions + size.deletions > 0 ? (
              <span className="ms-1.5 font-mono text-xs tabular-nums">
                <span className="text-diff-addition-foreground">+{size.additions}</span> <span className="text-diff-deletion-foreground">−{size.deletions}</span>
              </span>
            ) : null}
          </span>
        }
        status={
          failed ? (
            <span className="shrink-0 text-xs tabular-nums text-error-foreground">{exitCode ? t("item.exitCode", { code: exitCode }) : t("item.failed")}</span>
          ) : item.status === "pending" ? (
            <span className="shrink-0 text-xs text-warning-foreground">{t("item.pending")}</span>
          ) : item.status === "cancelled" ? (
            <span className="shrink-0 text-xs">{t("item.stop.cancelled")}</span>
          ) : null
        }
        detail={activity || undefined}
      >
        {open ? (
          <WorkLogDetails className={nested ? "px-2" : "px-0.5"}>
            {omitted ? <ToolBodyLoader threadId={threadId} itemIds={[item.id]} /> : null}
            {steps?.length ? <SubagentSteps steps={steps} threadId={threadId} /> : null}
            {(steps?.length && !failed ? [] : body).map((block, index) => {
              switch (block.type) {
                case "terminal":
                  return (
                    <TerminalBlock key={index} command={block.command && unwrapShell(block.command)} cwd={block.cwd} output={block.output} exitCode={block.exitCode} running={running} />
                  );
                case "diff":
                  return <DiffBlock key={index} block={block} />;
                case "markdown":
                  return <MarkdownBlock key={index} text={block.text} />;
                case "text":
                  return <TextBlock key={index} text={block.text} />;
                case "image": {
                  const src = `data:${block.mimeType};base64,${block.data}`;
                  return (
                    <button
                      key={index}
                      type="button"
                      aria-label={t("image.expand")}
                      onClick={() => actions.openLightbox({ src, alt: t("item.image") })}
                      className="self-start cursor-zoom-in rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <img alt="" src={src} className="max-h-64 max-w-full rounded-lg border" />
                    </button>
                  );
                }
              }
            })}
            {raw === "open" ? (
              <>
                {item.input !== null ? <JsonBlock label={t("item.input")} value={item.input} /> : null}
                {item.output !== null ? <JsonBlock label={t("item.output")} value={item.output} /> : null}
              </>
            ) : raw === "closed" ? (
              <button type="button" onClick={() => setShowRaw(true)} className="self-start text-xs text-muted-foreground hover:text-foreground hover:underline">
                {t("item.raw")}
              </button>
            ) : null}
          </WorkLogDetails>
        ) : null}
      </WorkLogRow>
      {item.childThreadIds.map((childId) => (
        <ChildSessionCapsule key={childId} threadId={childId} call={item} callRunning={running} />
      ))}
    </div>
  );
});

function SubagentSteps({ steps: latest, threadId }: { steps: Item[]; threadId: string }) {
  const steps = useDeferredValue(latest);
  const times = useMemo(() => followingTimes(steps), [steps]);
  const ref = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useLayoutEffect(() => {
    if (following.current && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [steps]);
  return (
    <div
      ref={ref}
      onScroll={(event) => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
        following.current = scrollHeight - scrollTop - clientHeight < 24;
      }}
      className="ms-2 max-h-96 overflow-auto"
    >
      {steps.map((step) => {
        switch (step.type) {
          case "agent_message":
            return (
              <div key={step.id} className="px-2 py-1 text-sm">
                <Markdown text={step.text} />
              </div>
            );
          case "reasoning":
            return <Reasoning key={step.id} item={step} durationMs={elapsed(step.ts, times.get(step.id))} nested />;
          case "tool_call":
            return <ToolCallRow key={step.id} item={step} threadId={threadId} nested />;
          case "notice":
            return <NoticeRow key={step.id} item={step} nested />;
          default:
            return null;
        }
      })}
    </div>
  );
}

function ChildSessionCapsule({ threadId, call, callRunning }: { threadId: string; call: ItemOf<"tool_call">; callRunning: boolean }) {
  const t = useT();
  const summary = useStore((s) => s.threads[threadId] ?? s.open[threadId]?.summary);
  const active = useStore((s) => s.rightDrawer?.kind === "child" && s.rightDrawer.threadId === threadId);
  return (
    <button
      type="button"
      data-child-capsule={threadId}
      aria-pressed={active}
      onClick={() => actions.openChildDrawer(threadId)}
      className={cn(
        "group/capsule my-1 flex h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-card-border bg-card px-2.5 text-left text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
        active && "bg-secondary",
      )}
    >
      <span className="shrink-0 font-medium">{t("item.subagent")}</span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{summary?.title}</span>
      <ChildOutcome child={summary} call={call} callRunning={callRunning} />
      <span className="shrink-0 text-xs text-muted-foreground group-hover/capsule:text-foreground">{t("item.inspect")}</span>
    </button>
  );
}

export const PlanCard = memo(function PlanCard({ item }: { item: ItemOf<"plan"> }) {
  const t = useT();
  const done = item.entries.filter((entry) => entry.status === "completed").length;
  return (
    <div className="rounded-xl border border-card-border bg-card px-3 py-2.5">
      <div className="mb-1.5 flex items-center gap-2 text-sm">
        <span className="font-medium">{t("item.plan")}</span>
        <span className="text-xs text-muted-foreground">{t("item.planProgress", { done, total: item.entries.length })}</span>
      </div>
      <ol className="flex flex-col gap-1">
        {item.entries.map((entry, index) => (
          <li key={index} className="flex items-start gap-2 text-sm leading-relaxed">
            {entry.status === "completed" ? (
              <CircleCheckIcon className="mt-1 size-3.5 shrink-0 text-success" />
            ) : entry.status === "in_progress" ? (
              <CircleDotIcon className="mt-1 size-3.5 shrink-0 text-info" />
            ) : (
              <CircleDashedIcon className="mt-1 size-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className={cn(entry.status === "completed" ? "text-muted-foreground line-through decoration-muted-foreground/40" : entry.status === "in_progress" ? "font-medium" : "text-foreground/80")}>
              {entry.content}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
});

function resolutionLabel(item: ItemOf<"request">, t: Translate) {
  const resolution = item.resolution;
  if (!resolution) return null;
  if (resolution.type === "cancelled") return t("request.cancelled");
  if (resolution.type === "timed_out") return t("request.timedOut");
  if (resolution.type === "answered") {
    const answers = Object.values(resolution.answers).flat().join(", ");
    return answers ? `${t("request.answered")}: ${answers}` : t("request.answered");
  }
  const option = item.body.type === "permission" ? item.body.options.find((o) => o.id === resolution.optionId) : null;
  return t("request.chosen", { label: option?.label ?? resolution.optionId });
}

function useCountdown(expiresAt: number | null | undefined) {
  const [remainingMs, setRemainingMs] = useState<number | null>(() => (expiresAt != null ? Math.max(0, expiresAt - Date.now()) : null));
  useEffect(() => {
    if (expiresAt == null) {
      setRemainingMs(null);
      return;
    }
    const tick = () => {
      const next = Math.max(0, expiresAt - Date.now());
      setRemainingMs(next);
      return next;
    };
    if (tick() <= 0) return;
    const timer = window.setInterval(() => {
      if (tick() <= 0) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);
  return remainingMs;
}

/** A card that just appeared must not take the first digit of a message being started. */
const COMPOSER_GRACE_MS = 500;

/** This thread's composer while it holds nothing, so a digit typed there cannot belong to a message. */
function emptyComposer(target: EventTarget | null, threadId: string) {
  if (!(target instanceof HTMLTextAreaElement) || target.dataset.composer !== threadId || target.value !== "") return null;
  return useStore.getState().drafts[threadId]?.attachments.length ? null : target;
}

function PermissionCard({ item, options, threadId }: { item: ItemOf<"request">; options: PermissionOption[]; threadId: string }) {
  const t = useT();
  const remainingMs = useCountdown(item.expiresAt);
  const cardRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const primary = options.findIndex((option) => option.kind === "allow_once");
  const select = (optionId: string) => {
    if (busy) return;
    setBusy(true);
    void actions.respond(threadId, item.requestId, { type: "selected", optionId }).finally(() => setBusy(false));
  };
  const onKeyRef = useRef<(event: KeyboardEvent, shownAt: number) => void>(() => undefined);
  onKeyRef.current = (event, shownAt) => {
    const card = cardRef.current;
    if (!card || event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const composer = emptyComposer(event.target, threadId);
    const option = options[questionShortcutIndex(event, composer ?? card) ?? -1];
    if (!option || (event.repeat && !busy)) return;
    // With several requests waiting, a digit in the composer would not say which one it answers.
    const ambiguous = () => document.querySelectorAll(`[data-permission-card="${CSS.escape(threadId)}"]`).length > 1;
    if (composer && (performance.now() - shownAt < COMPOSER_GRACE_MS || ambiguous())) return;
    event.preventDefault();
    select(option.id);
  };
  useEffect(() => {
    const shownAt = performance.now();
    const onKeyDown = (event: KeyboardEvent) => onKeyRef.current(event, shownAt);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  return (
    <div
      ref={cardRef}
      tabIndex={-1}
      role="group"
      aria-label={t("request.waiting")}
      data-permission-card={threadId}
      className="rounded-xl border border-card-border bg-card p-3 text-sm text-card-foreground shadow-raised outline-none"
    >
      <div className="flex items-start gap-2">
        <ShieldIcon className="mt-0.5 size-4 shrink-0 text-warning" />
        <span className="min-w-0 flex-1 font-medium wrap-anywhere">{item.title}</span>
        {remainingMs != null ? (
          <span className="shrink-0 text-xs leading-5 tabular-nums text-muted-foreground">{t("request.autoDenyIn", { time: formatCountdown(remainingMs) })}</span>
        ) : null}
      </div>
      {item.detail ? (
        <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-muted px-3 py-2 font-mono text-xs leading-relaxed wrap-anywhere">{item.detail}</pre>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {options.map((option, index) => (
          <Button
            key={option.id}
            size="sm"
            variant={index === primary ? "default" : "outline"}
            disabled={busy}
            aria-keyshortcuts={index < 9 ? String(index + 1) : undefined}
            onClick={() => select(option.id)}
          >
            {option.label}
            {index < 9 ? <Kbd className="-me-1 h-4 min-w-4 bg-current/12 text-2xs text-current pointer-coarse:hidden">{index + 1}</Kbd> : null}
          </Button>
        ))}
      </div>
    </div>
  );
}

export const RequestItem = memo(function RequestItem({ item, threadId, nested }: { item: ItemOf<"request">; threadId: string; nested?: boolean }) {
  const t = useT();
  const questionTitle = useQuestionTitle(item, threadId);
  const { body, resolution } = item;
  if (!resolution) {
    if (body.type === "questions") return <QuestionCard item={item} questions={body.questions} threadId={threadId} />;
    return <PermissionCard item={item} options={body.options} threadId={threadId} />;
  }
  const rejected =
    resolution.type === "cancelled" ||
    resolution.type === "timed_out" ||
    (resolution.type === "selected" &&
      body.type === "permission" &&
      body.options.find((option) => option.id === resolution.optionId)?.kind.startsWith("reject"));
  return (
    <WorkLogRow
      nested={nested}
      label={body.type === "questions" ? questionTitle : item.title}
      status={<span className={cn("min-w-0 max-w-1/2 shrink-0 truncate", rejected ? "text-error-foreground" : "text-secondary-foreground")}>{resolutionLabel(item, t)}</span>}
    />
  );
});

/** Longer notices fold into one line. */
const NOTICE_LINE_CHARS = 120;

/** An error or a warning says so first, unless its own words already do. */
function noticeText(level: NoticeLevel, text: string, t: Translate) {
  if (level === "info" || (level === "error" ? /^(error|failed|failure)\b/i : /^warning\b/i).test(text)) return text;
  return `${t(level === "error" ? "notice.error" : "alert.warning")} ${text}`;
}

/** agy's words for a turn that broke off because a terminal opened the conversation: that cancels
 * the tool calls that still wait. */
const OPENED_ELSEWHERE = /expected pending tool step at index \d+, got status \S*CANCELED/;

/** What an agent attached to a notice, as text. */
function noticeDetail(detail: ItemOf<"notice">["detail"]): string {
  if (detail === null) return "";
  return typeof detail === "string" ? detail.trim() : JSON.stringify(detail, null, 2);
}

/** One line for the message, and a smaller one for what a problem adds to it. The row opens on
 * everything the first line leaves out. */
export const NoticeRow = memo(function NoticeRow({ item, nested }: { item: ItemOf<"notice">; nested?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const text = item.text.trim();
  const [message = "", ...rest] = text.split("\n");
  const long = message.length > NOTICE_LINE_CHARS;
  const elsewhere = item.level === "error" && OPENED_ELSEWHERE.test(text);
  const more = long || elsewhere ? text : rest.join("\n").trim();
  const detail = noticeDetail(item.detail);
  const expandable = more !== "" || detail !== "";
  const second = item.level === "info" ? "" : [...rest, detail].map((line) => line.trim()).filter(Boolean).join(" ");
  const inset = nested ? "px-2" : "px-0.5";
  return (
    <div>
      <WorkLogRow nested={nested} label={elsewhere ? t("notice.openedElsewhere") : noticeText(item.level, message, t)} wrap={!expandable || elsewhere} expanded={open} onToggle={expandable ? () => setOpen(!open) : undefined}>
        {open ? (
          <WorkLogDetails className={cn("max-h-96 overflow-auto whitespace-pre-wrap text-sm text-secondary-foreground wrap-anywhere", inset)}>
            {more ? <div>{more}</div> : null}
            {detail ? <div className="font-mono text-xs leading-5 text-muted-foreground">{detail}</div> : null}
          </WorkLogDetails>
        ) : null}
      </WorkLogRow>
      {second && !open ? <p className={cn("truncate pb-1 text-xs text-muted-foreground", inset)}>{second}</p> : null}
    </div>
  );
});

function CopyAnswerButton({ answerText }: { answerText: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  return (
    <Tip label={copied ? t("common.copied") : t("item.copyAnswer")}>
      <Button
        size="icon-xs"
        variant="ghost-muted"
        aria-label={t("item.copyAnswer")}
        onClick={() => {
          void copyText(answerText).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          });
        }}
      >
        {copied ? <CheckIcon className="size-3.5 text-success" /> : <CopyIcon className="size-3.5" />}
      </Button>
    </Tip>
  );
}

const FOOTER = "flex min-h-7 items-center gap-1 text-xs tabular-nums text-muted-foreground";
/** Shown while its own row, or the answer in the row above it, is hovered. */
const REVEALED =
  "opacity-0 transition-opacity duration-150 focus-within:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100 [[data-row-id]:hover_&]:opacity-100 [[data-row-id]:hover+*_&]:opacity-100";

/** Copy and age for an answer whose native history recorded no turn end. */
export const AnswerFooter = memo(function AnswerFooter({ answerText, ts, isLast }: { answerText: string; ts: number | null; isLast: boolean }) {
  const t = useT();
  const lang = useLang();
  const now = useTimelineNow();
  return (
    <div className={cn(FOOTER, !isLast && REVEALED)}>
      <CopyAnswerButton answerText={answerText} />
      {ts !== null ? <span className="ps-1">{agoText(ts, t, now, htmlLangTag(lang))}</span> : null}
    </div>
  );
});

export const TurnEnd = memo(function TurnEnd({
  item,
  turn,
  options,
  answerText,
  isLast,
  onFork,
  forkLabel,
}: {
  item: ItemOf<"turn_end">;
  turn?: TurnMeta;
  options?: ConfigOption[];
  answerText?: string;
  isLast?: boolean;
  onFork?: () => void;
  forkLabel?: string;
}) {
  const t = useT();
  const lang = useLang();
  const now = useTimelineNow();
  const forkText = forkLabel ?? t("item.forkFromHere");
  const stopLabel = item.stopReason !== "end_turn" ? t(`item.stop.${item.stopReason}`) : null;
  const duration = item.durationMs != null ? t("item.turnEnd", { duration: formatDuration(item.durationMs) }) : null;
  const tokens =
    item.usage && (item.usage.input != null || item.usage.output != null)
      ? t("item.turnTokens", { input: formatTokens(item.usage.input), output: formatTokens(item.usage.output) })
      : null;
  const { model, effort, thinkingMs } = item.run ?? {};
  const setup = [
    model && recordedLabel(options?.find((option) => option.category === "model"), model, t),
    effort && recordedLabel(options?.find((option) => option.category === "thought_level"), effort, t),
  ].filter(Boolean).join(" · ");
  const started = turn?.startedAt != null ? t("item.turnStarted", { time: startTime(turn.startedAt, htmlLangTag(lang)) }) : null;
  const details = [
    [started, duration && t("item.turnTook", { duration })].filter(Boolean).join(" · "),
    thinkingMs ? t("item.turnThinking", { duration: formatDuration(Math.max(1000, thinkingMs)) }) : "",
    tokens ?? "",
  ].filter(Boolean);
  const hasCopy = !!answerText?.trim();
  if (!stopLabel && !setup && !duration && !tokens && !hasCopy && !onFork) return null;

  const when = item.ts !== null ? agoText(item.ts, t, now, htmlLangTag(lang)) : (duration ?? tokens);
  const meta = [when, turn?.changed || !when ? setup : ""].filter(Boolean).join(" · ");
  return (
    <div className={FOOTER}>
      {stopLabel ? (
        <span className={cn("pe-1", item.stopReason === "error" ? "text-error-foreground" : "text-warning-foreground")}>{stopLabel}</span>
      ) : null}
      <div className={cn("flex items-center gap-1", !isLast && REVEALED)}>
        {hasCopy ? <CopyAnswerButton answerText={answerText!} /> : null}
        {onFork ? (
          <Tip label={forkText}>
            <Button size="icon-xs" variant="ghost-muted" aria-label={forkText} onClick={onFork}>
              <GitForkIcon className="size-3.5" />
            </Button>
          </Tip>
        ) : null}
        {meta && (setup || details.length > 0) ? (
          <Popover>
            <PopoverTrigger
              openOnHover
              delay={200}
              aria-label={`${t("item.turnDetails")}: ${meta}`}
              className="cursor-pointer select-none rounded-sm px-1 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-popup-open:text-foreground pointer-coarse:-my-2 pointer-coarse:py-2"
            >
              {meta}
            </PopoverTrigger>
            <PopoverPopup side="top" className="gap-0.5 px-3 py-2 text-xs tabular-nums text-muted-foreground">
              {setup ? <span className="font-medium text-foreground">{setup}</span> : null}
              {details.map((line) => <span key={line}>{line}</span>)}
            </PopoverPopup>
          </Popover>
        ) : meta ? (
          <span className="px-1">{meta}</span>
        ) : null}
      </div>
    </div>
  );
});
