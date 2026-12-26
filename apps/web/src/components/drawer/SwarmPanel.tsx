import { type KeyboardEvent, useCallback, useId, useMemo, useRef } from "react";
import type { SwarmSnapshot } from "~/api/types";
import { useT } from "~/i18n";
import { relativeTime } from "~/lib/format";
import { primaryThreadId } from "~/lib/primaryAgent";
import { isSwarmLive } from "~/lib/swarm";
import { cn } from "~/lib/utils";
import { actions, useStore } from "~/state/store";
import { BOARD_PAGE, loadBoard, parentLookup, swarmOfThread, useSwarmBoard, useSwarms } from "~/state/swarm";
import { type Mentions, MentionsContext, ThreadCwdContext } from "../chat/threadContext";
import { useNow } from "../hooks";
import { Board } from "./swarm/Board";
import { EVERYONE } from "./swarm/boardRules";
import { Graph } from "./swarm/Graph";
import { Members } from "./swarm/Members";
import { NoSwarm } from "./swarm/NoSwarm";
import { Overview } from "./swarm/Overview";
import { type SwarmOverview, swarmOverview } from "./swarm/overviewModel";
import { PanelError, PanelSkeleton } from "./swarm/PanelStates";
import { LiveDot } from "./swarm/parts";
import { SWARM_TABS, type SwarmTab, useViewState } from "./swarm/viewMemory";

export function SwarmPanel({ threadId }: { threadId: string }) {
  const connection = useStore((s) => s.connection);
  const list = useSwarms((s) => s.list);
  const memberOf = useSwarms((s) => s.memberOf);
  const sessionId = useStore((s) => swarmOfThread(threadId, parentLookup(s.threads), { list, memberOf }));
  const board = useSwarmBoard(sessionId, connection);
  if (!sessionId || board?.exists === false) return <NoSwarm connection={connection} />;
  return <SwarmView key={sessionId} sessionId={sessionId} threadId={threadId} board={board} />;
}

function SwarmView({ sessionId, threadId, board }: { sessionId: string; threadId: string; board: SwarmSnapshot | undefined }) {
  const t = useT();
  const now = useNow(15_000);
  const summary = useSwarms((s) => s.list.find((swarm) => swarm.sessionId === sessionId));
  const error = useSwarms((s) => s.boardErrors[sessionId]);
  const cwd = useStore((s) => (s.threads[primaryThreadId(sessionId)] ?? s.threads[threadId])?.cwd ?? null);
  const [tab, setTab] = useViewState(sessionId, "tab");
  const panelId = useId();
  const live = !!summary && isSwarmLive(summary, now);
  /** A question the coordinator put to the user in its own conversation. */
  const asking = useStore((s) => {
    const thread = s.threads[primaryThreadId(sessionId)];
    return !!thread && (thread.status === "awaiting_input" || thread.openQuestion);
  });
  const model = useMemo(() => (board ? swarmOverview(board, asking) : null), [board, asking]);
  const updatedAt = Math.max(summary?.updatedAt ?? 0, board?.updatedAt ?? 0);

  const openMember = useCallback(
    (name: string) => {
      const member = useSwarms.getState().boards[sessionId]?.members.find((entry) => entry.name === name);
      const target = member?.conversationId ? primaryThreadId(member.conversationId) : null;
      if (target && target !== threadId) actions.openChildDrawer(target);
      else setTab("members");
    },
    [sessionId, threadId, setTab],
  );
  const members = board?.members.map((member) => member.name).join("\n") ?? "";
  const mentions = useMemo<Mentions>(() => ({ names: new Set([...members.split("\n").filter(Boolean), EVERYONE]), onSelect: openMember }), [members, openMember]);

  return (
    <>
      <div className="shrink-0 border-b px-4 pt-3.5">
        <div className="flex h-5 min-w-0 items-center gap-3">
          <h2 title={board?.title ?? summary?.title} className="min-w-0 flex-1 truncate text-sm font-semibold">
            {board?.title ?? summary?.title ?? t("swarm.title")}
          </h2>
          {updatedAt > 0 ? (
            <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <LiveDot live={live} />
              {live ? t("swarm.live") : t("swarm.quiet", { time: relativeTime(updatedAt, t, now) })}
            </span>
          ) : null}
        </div>
        <Tabs
          tab={tab}
          onSelect={setTab}
          panelId={panelId}
          needs={live ? (model?.needs.length ?? 0) : 0}
          counts={{
            board: board?.totalMessages ?? summary?.messageCount,
            members: board?.members.filter((member) => !member.killed).length ?? summary?.memberCount,
          }}
        />
      </div>
      {error ? <PanelError message={error} onRetry={() => loadBoard(sessionId, Math.max(BOARD_PAGE, board?.messages.length ?? 0))} /> : null}
      <div
        key={tab}
        role="tabpanel"
        id={panelId}
        aria-labelledby={`${panelId}-${tab}`}
        className={cn("flex min-h-0 flex-1 flex-col", tab !== "board" && "overflow-y-auto")}
      >
        {board && model ? (
          <MentionsContext value={mentions}>
            <ThreadCwdContext value={cwd}>
              <TabBody tab={tab} board={board} model={model} threadId={threadId} live={live} now={now} onOpen={openMember} />
            </ThreadCwdContext>
          </MentionsContext>
        ) : error ? null : (
          <PanelSkeleton />
        )}
      </div>
    </>
  );
}

function TabBody({ tab, threadId, ...props }: { tab: SwarmTab; threadId: string; board: SwarmSnapshot; model: SwarmOverview; live: boolean; now: number; onOpen: (name: string) => void }) {
  switch (tab) {
    case "overview":
      return <Overview {...props} />;
    case "board":
      return <Board board={props.board} />;
    case "members":
      return <Members board={props.board} threadId={threadId} live={props.live} now={props.now} needsYou={props.model.needs.length > 0} onOpen={props.onOpen} />;
    case "graph":
      return <Graph board={props.board} model={props.model} live={props.live} onOpen={props.onOpen} />;
  }
}

function Tabs({
  tab,
  onSelect,
  panelId,
  needs,
  counts,
}: {
  tab: SwarmTab;
  onSelect: (tab: SwarmTab) => void;
  panelId: string;
  /** What waits for the user, shown as a badge on the overview. */
  needs: number;
  counts: Partial<Record<SwarmTab, number>>;
}) {
  const t = useT();
  const buttons = useRef<Partial<Record<SwarmTab, HTMLButtonElement | null>>>({});
  const onKeyDown = (event: KeyboardEvent) => {
    const index = SWARM_TABS.indexOf(tab);
    const last = SWARM_TABS.length - 1;
    const next = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onSelect(SWARM_TABS[next]!);
    buttons.current[SWARM_TABS[next]!]?.focus();
  };
  return (
    <div role="tablist" aria-label={t("swarm.title")} onKeyDown={onKeyDown} className="mt-2 flex gap-5">
      {SWARM_TABS.map((entry) => {
        const active = entry === tab;
        return (
          <button
            key={entry}
            ref={(element) => {
              buttons.current[entry] = element;
            }}
            type="button"
            role="tab"
            id={`${panelId}-${entry}`}
            aria-selected={active}
            aria-controls={panelId}
            tabIndex={active ? 0 : -1}
            onClick={() => onSelect(entry)}
            className={cn(
              "relative flex h-[34px] shrink-0 items-center gap-1.5 text-[0.8125rem] font-medium outline-none transition-colors after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-t-full focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              active ? "text-foreground after:bg-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t(`swarm.${entry}`)}
            {counts[entry] ? <span className="text-xs font-normal tabular-nums text-muted-foreground">{counts[entry]}</span> : null}
            {entry === "overview" && needs > 0 ? (
              <span title={t("swarm.needCount", { n: needs })} className="flex h-4 min-w-4 items-center justify-center rounded-full bg-secondary px-1.25 text-2xs font-semibold tabular-nums text-foreground">
                {needs}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
