import { useMemo, useRef, useState } from "react";
import { RpcFailure } from "~/api/protocol";
import type { ContentBlock } from "~/api/types";
import { useT } from "~/i18n";
import { primarySessionId } from "~/lib/primaryAgent";
import { isQuickChatFolder, isScratchOrTempPath } from "~/lib/quickChats";
import { rememberAgentOption, usePrefs } from "~/state/prefs";
import { actions, canAskSide, type OpenThread, useStore } from "~/state/store";
import { Composer } from "./Composer";
import { useKnownCommands } from "./knownCommands";
import type { LocalCommand } from "./localCommands";
import { SignInCard } from "./NewThread";
import { useThreadOptions } from "./threadOptions";

export function ThreadComposer({ thread, autoFocus = true, placeholder }: { thread: OpenThread; autoFocus?: boolean; placeholder?: string }) {
  const t = useT();
  const summary = useStore((s) => s.threads[thread.summary.id] ?? thread.summary);
  const agent = useStore((s) => s.agents.find((a) => a.id === summary.agentId));
  const app = useStore((s) => s.app);
  const projects = useStore((s) => s.projects);
  const bypassMemoryScope = usePrefs((s) => s.bypassMemoryScope);
  const agentName = agent?.name ?? summary.agentId;
  const running = summary.status === "running" || summary.status === "awaiting_input";
  const [signIn, setSignIn] = useState(false);
  const threadId = summary.id;
  const canAsk = useStore((s) => canAskSide(s, threadId));
  const canFork = !!agent?.capabilities.fork.whole && summary.resumable && !running;
  const options = useThreadOptions(thread, summary);
  const commands = useKnownCommands(summary.agentId, thread.commands);
  const planMode = options.find((option) => option.category === "mode" && option.choices.some((choice) => choice.value === "plan"));

  const changeOption = async (optionId: string, value: string) => {
    const option = options.find((entry) => entry.id === optionId);
    const applied = await actions.setOption(threadId, optionId, value);
    if (option && applied) {
      const activeModel = option.category === "model" ? value : options.find((entry) => entry.category === "model")?.currentValue;
      rememberAgentOption(summary.agentId, realProjectCwd, option, value, undefined, activeModel, bypassMemoryScope);
    }
    return !!applied;
  };
  const send = (content: ContentBlock[]) =>
    actions.send(threadId, content).catch((error: unknown) => {
      if (needsAuth(error)) setSignIn(true);
      throw error;
    });

  // The commands act on the latest render, so the list itself can stay the same between keystrokes.
  const run = useRef({ changeOption, send });
  run.current = { changeOption, send };
  const planOptionId = planMode?.id;
  const localCommands = useMemo(() => {
    const list: LocalCommand[] = [];
    if (canAsk) {
      list.push({
        name: "btw",
        description: t("side.command"),
        takesText: true,
        run: (question) => {
          const chat = actions.startSideChat(threadId, true);
          if (question) actions.askSide(threadId, chat, question);
        },
      });
    }
    if (canFork) list.push({ name: "fork", description: t("command.fork"), takesText: false, run: () => void actions.forkThread(threadId) });
    if (planOptionId) {
      list.push({
        name: "plan",
        description: t("command.plan"),
        takesText: true,
        run: (text) =>
          void run.current.changeOption(planOptionId, "plan").then((applied) => {
            if (!text) return;
            actions.updateDraft(threadId, (current) => ({ ...current, text }));
            if (applied) void actions.sendDraft(threadId, run.current.send);
          }),
      });
    }
    if (primarySessionId(threadId)) list.push({ name: "swarm", description: t("command.swarm"), takesText: ["board"], run: () => actions.openPanel({ kind: "swarm" }) });
    return list;
  }, [canAsk, canFork, planOptionId, threadId, t]);
  const needsSignIn = agent && (signIn || agent.auth.state === "required");
  const realProjectCwd =
    summary.cwd && !isScratchOrTempPath(summary.cwd) && !isQuickChatFolder(summary.cwd, projects, app) ? summary.cwd : null;
  return (
    <>
    {needsSignIn ? <SignInCard agent={agent} onDone={() => setSignIn(false)} /> : null}
    <Composer
      draftKey={summary.id}
      agentName={agentName}
      cwd={summary.cwd}
      options={options}
      optionsHint={summary.live || summary.model ? undefined : t("composer.optionsDetached")}
      commands={commands}
      localCommands={localCommands}
      queue={thread.queue}
      onCancelQueued={(queueId) => void actions.cancelQueued(threadId, queueId)}
      onOptionChange={(optionId, value, level) =>
        void changeOption(optionId, value).then((applied) => {
          if (applied && level) void run.current.changeOption(level.optionId, level.value);
        })
      }
      onSubmit={send}
      onStop={() => void actions.interrupt(summary.id)}
      running={running}
      midTurnInput={agent?.capabilities.midTurnInput}
      imageInput={agent?.capabilities.imageInput ?? false}
      readOnly={!summary.resumable}
      placeholder={summary.resumable ? (placeholder ?? t("composer.placeholder")) : t("composer.readOnly")}
      usage={thread.usage}
      agent={agent}
      autoFocus={autoFocus}
    />
    </>
  );
}

export function needsAuth(error: unknown) {
  return error instanceof RpcFailure && (error.code === "auth_required" || /authenticat/i.test(error.message));
}
