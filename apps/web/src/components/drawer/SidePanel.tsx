import { CheckIcon, CircleAlertIcon, CopyIcon, MessageCirclePlusIcon, RotateCcwIcon, XIcon } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { SideAnswer } from "~/api/types";
import { useT } from "~/i18n";
import { formatDuration } from "~/lib/format";
import { sideChatOf } from "~/lib/sideChats";
import { copyText } from "~/lib/utils";
import { actions, canAskSide, type SideQuestion, sideDraftKey, useStore } from "~/state/store";
import { Composer } from "../chat/Composer";
import { Markdown } from "../chat/Markdown";
import { MessageText } from "../chat/MessageText";
import { SelectionActions } from "../chat/SelectionActions";
import { ThreadCwdContext } from "../chat/threadContext";
import { liveStepText } from "../chat/workSteps";
import { useNow } from "../hooks";
import { Button } from "../ui/button";
import { Tip } from "../ui/overlay";

const NO_QUESTIONS: SideQuestion[] = [];
const NO_ANSWERS: SideAnswer[] = [];
const NEAR_BOTTOM_PX = 48;

/** Questions about the conversation that never enter it. The agent answers from a throwaway branch,
 * so the main turn keeps running. `chat` names the tab; each one holds its own questions, which
 * stay when it closes. */
export function SidePanel({ threadId, chat }: { threadId: string; chat: string }) {
  const t = useT();
  const all = useStore((s) => s.open[threadId]?.sideAnswers ?? NO_ANSWERS);
  const asked = useStore((s) => s.sideQuestions[threadId] ?? NO_QUESTIONS);
  const cwd = useStore((s) => (s.threads[threadId] ?? s.open[threadId]?.summary)?.cwd ?? null);
  const agent = useStore((s) => {
    const agentId = (s.threads[threadId] ?? s.open[threadId]?.summary)?.agentId;
    return s.agents.find((entry) => entry.id === agentId);
  });
  const supported = useStore((s) => canAskSide(s, threadId));
  // A side question starts from what the conversation's context holds.
  const parentUsage = useStore((s) => s.open[threadId]?.usage);
  const listRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const answers = useMemo(() => all.filter((answer) => sideChatOf(answer) === chat), [all, chat]);
  const questions = useMemo(() => asked.filter((entry) => entry.chat === chat), [asked, chat]);
  const compactingSince = questions.find((entry) => entry.error === null)?.progress?.compactingSince;
  const usage = useMemo(() => (parentUsage && compactingSince ? { ...parentUsage, compactingSince } : parentUsage), [parentUsage, compactingSince]);
  const pending = questions.some((entry) => entry.error === null);
  const empty = answers.length + questions.length === 0;

  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && following.current) list.scrollTop = list.scrollHeight;
  }, [answers, questions]);

  const ask = (question: string) => {
    following.current = true;
    actions.askSide(threadId, chat, question);
  };

  return (
    <>
      <ThreadCwdContext value={cwd}>
        <div
          ref={listRef}
          data-quote-root={`side:${chat}`}
          onScroll={(event) => {
            const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
            following.current = scrollHeight - scrollTop - clientHeight < NEAR_BOTTOM_PX;
          }}
          className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 pt-4 pb-8"
        >
          {empty ? (
            <div className="m-auto flex max-w-72 flex-col items-center gap-3 text-center text-sm text-muted-foreground">
              <MessageCirclePlusIcon className="size-8 stroke-1" />
              {t("side.hint")}
            </div>
          ) : null}
          {answers.map((entry) => (
            <Exchange key={entry.id} threadId={threadId} question={entry.question}>
              <div data-quote-source className="text-sm leading-relaxed">
                <Markdown text={entry.answer} />
              </div>
              <div className="-ms-1 mt-1 flex opacity-0 transition-opacity focus-within:opacity-100 group-hover/exchange:opacity-100 pointer-coarse:opacity-100">
                <CopyButton label={t("item.copyAnswer")} text={() => entry.answer} />
              </div>
            </Exchange>
          ))}
          {questions.map((entry) => (
            <Exchange key={entry.id} threadId={threadId} question={entry.question}>
              {entry.progress?.answer ? (
                <div data-quote-source className="text-sm leading-relaxed">
                  <Markdown text={entry.progress.answer} streaming={entry.error === null} className={entry.error === null ? "streaming" : undefined} />
                </div>
              ) : null}
              {entry.error === null ? (
                <LiveStep entry={entry} />
              ) : (
                <div className="mt-1 flex items-start gap-2 text-sm">
                  <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-error" />
                  <span className="min-w-0 flex-1 wrap-anywhere text-muted-foreground">{entry.error}</span>
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={!supported || pending}
                    onClick={() => {
                      actions.dismissSideQuestion(threadId, entry.id);
                      ask(entry.question);
                    }}
                  >
                    <RotateCcwIcon />
                    {t("common.retry")}
                  </Button>
                  <Button size="icon-xs" variant="ghost-muted" aria-label={t("common.close")} onClick={() => actions.dismissSideQuestion(threadId, entry.id)}>
                    <XIcon />
                  </Button>
                </div>
              )}
            </Exchange>
          ))}
          {agent && !agent.capabilities.sideQuestionHistory && answers.length > 0 ? (
            <p className="text-center text-xs text-muted-foreground">{t("side.separate", { agent: agent.name })}</p>
          ) : null}
        </div>
      </ThreadCwdContext>
      <SelectionActions threadId={threadId} scrollerRef={listRef} />
      <div className="shrink-0 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <Composer
          key={chat}
          draftKey={sideDraftKey(chat)}
          agentName={agent?.name ?? ""}
          cwd={cwd}
          options={[]}
          commands={[]}
          onOptionChange={() => undefined}
          onSubmit={async (content) => {
            const text = content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n");
            if (text.trim()) ask(text);
          }}
          imageInput={false}
          readOnly={!supported}
          sendBlocked={pending ? t("step.working") : null}
          running={pending}
          onStop={() => actions.stopSide(threadId, chat)}
          placeholder={t("composer.placeholder")}
          agent={agent}
          usage={usage}
          autoFocus
        />
      </div>
    </>
  );
}

/** What the agent does before and between the parts of its answer, and for how long now. */
function LiveStep({ entry }: { entry: SideQuestion }) {
  const t = useT();
  const now = useNow(1000);
  const { progress } = entry;
  if (progress?.answer && !progress.step && !progress.compactingSince) return null;
  const label = progress?.compactingSince ? t("compaction.running") : !progress ? t("step.working") : progress.step ? liveStepText(progress.step, t) : t("item.thinking");
  return (
    <div className="flex min-w-0 gap-2 text-sm">
      <span role="status" className="live-tool-shine min-w-0 truncate">
        {label}
      </span>
      <span className="shrink-0 text-muted-foreground tabular-nums">{formatDuration(Math.max(0, now - entry.askedAt))}</span>
    </div>
  );
}

function Exchange({ threadId, question, children }: { threadId: string; question: string; children: ReactNode }) {
  return (
    <div data-side-question className="group/exchange flex flex-col gap-3">
      <div className="max-w-[80%] self-end rounded-[20px] border border-card-border bg-card px-4 py-2.5 text-sm leading-relaxed shadow-raised">
        <MessageText threadId={threadId} text={question} />
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function CopyButton({ label, text }: { label: string; text: () => string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1200);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <Tip label={label}>
      <Button size="icon-sm" variant="ghost-muted" aria-label={label} onClick={() => void copyText(text()).then((ok) => ok && setCopied(true))}>
        {copied ? <CheckIcon /> : <CopyIcon />}
      </Button>
    </Tip>
  );
}
