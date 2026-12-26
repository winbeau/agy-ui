import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, PauseIcon, PlayIcon, SkipBackIcon } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useMemo, useState } from "react";
import type { SwarmSnapshot } from "~/api/types";
import { htmlLangTag, useDisplayLang, useT } from "~/i18n";
import { formatDuration } from "~/lib/format";
import { boardTime } from "~/lib/swarm";
import { cn } from "~/lib/utils";
import { Button } from "../../ui/button";
import { Tip } from "../../ui/overlay";
import { Spinner } from "../../ui/primitives";
import { Segmented } from "../../ui/segmented";
import { boardSpan } from "./graphModel";
import { HiveMap } from "./HiveMap";
import { MentionMap } from "./MentionMap";
import { isCoordinator, type SwarmOverview } from "./overviewModel";
import { BeeTile, LiveDot, PAGE } from "./parts";
import { postLine } from "./postText";
import { useEarlierMessages } from "./useEarlierMessages";
import { useViewState } from "./viewMemory";

const POST_MS = 1400;
const SPEEDS = [0.5, 1, 2, 4, 8];

export function Graph({ board, model, live, onOpen }: { board: SwarmSnapshot; model: SwarmOverview; live: boolean; onOpen: (name: string) => void }) {
  const t = useT();
  const lang = useDisplayLang();
  const { messages, members, sessionId } = board;
  const [view, setView] = useViewState(sessionId, "graph");
  const [speed, setSpeed] = useViewState(sessionId, "speed");
  const { loading, missing } = useEarlierMessages(board, true);
  /** How many posts the replay shows; null follows the board as it is. */
  const [shown, setShown] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const total = messages.length;
  const at = shown ?? total;
  const span = useMemo(() => boardSpan(messages), [messages]);

  const show = (count: number) => {
    setPlaying(false);
    setShown(count >= total ? null : Math.max(0, count));
  };
  const play = () => {
    if (!playing && shown === null) setShown(0);
    setPlaying(!playing);
  };
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      if (at + 1 >= total) {
        setPlaying(false);
        setShown(null);
      } else setShown(at + 1);
    }, POST_MS / speed);
    return () => clearTimeout(timer);
  }, [playing, at, total, speed]);

  const current = shown ? messages[shown - 1] : undefined;
  const time = current ? boardTime(current.time) : null;
  const waiting = missing && loading;
  const step = (label: string, icon: ReactNode, onClick: () => void, disabled: boolean) => (
    <Tip label={label}>
      <Button size="icon-sm" variant="ghost-muted" aria-label={label} disabled={disabled} onClick={onClick}>
        {icon}
      </Button>
    </Tip>
  );

  return (
    <div className={cn(PAGE, "flex flex-col px-4 pt-3 pb-8")}>
      <div className="flex min-w-0 items-center gap-1.5">
        {step(t("swarm.toStart"), <SkipBackIcon />, () => show(0), total === 0 || at === 0)}
        {step(t("swarm.previousPost"), <ChevronLeftIcon />, () => show(at - 1), at === 0)}
        <Button size="icon-sm" variant="secondary" aria-label={t(playing ? "swarm.pause" : "swarm.play")} disabled={total === 0 || waiting} onClick={play}>
          {playing ? <PauseIcon className="size-3.5 fill-current" /> : <PlayIcon className="size-3.5 fill-current" />}
        </Button>
        {step(t("swarm.nextPost"), <ChevronRightIcon />, () => show(at + 1), shown === null)}
        <input
          type="range"
          min={0}
          max={Math.max(1, total)}
          value={at}
          disabled={total === 0}
          aria-label={t("swarm.graph")}
          aria-valuetext={current ? `#${current.seq}` : t("swarm.live")}
          onChange={(event) => show(Number(event.target.value))}
          style={{ "--done": `${total ? (at / total) * 100 : 100}%` } as CSSProperties}
          className={cn(
            "mx-1 h-4 min-w-15 flex-1 cursor-pointer appearance-none rounded-full bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-ring",
            "[&::-webkit-slider-runnable-track]:h-0.75 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-[linear-gradient(to_right,var(--foreground)_var(--done),var(--input)_var(--done))]",
            "[&::-webkit-slider-thumb]:-mt-[4.5px] [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-foreground",
          )}
        />
        <button
          type="button"
          aria-pressed={shown === null}
          onClick={() => show(total)}
          className={cn("inline-flex h-6.5 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring", shown !== null && "text-muted-foreground")}
        >
          <LiveDot live={live && shown === null} />
          {t("swarm.live")}
        </button>
      </div>

      <div className="mt-1 flex min-h-7 flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="flex min-w-0 items-center gap-1.5 truncate text-xs tabular-nums text-muted-foreground">
          {waiting ? <Spinner className="size-3" /> : null}
          {current
            ? [`#${current.seq}`, time === null ? null : new Date(time).toLocaleString(htmlLangTag(lang), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })].filter(Boolean).join(" · ")
            : t("swarm.posts", { n: board.totalMessages, time: formatDuration(span) })}
        </span>
        <Segmented
          className="ms-auto"
          label={t("swarm.graph")}
          value={view}
          onChange={setView}
          options={[
            { value: "hive", label: t("swarm.hive") },
            { value: "mentions", label: t("swarm.mentions") },
          ]}
        />
        <span className="relative inline-flex items-center text-muted-foreground">
          <select
            aria-label={t("swarm.speed")}
            title={t("swarm.speed")}
            value={speed}
            onChange={(event) => setSpeed(Number(event.target.value))}
            className="h-6.5 cursor-pointer appearance-none rounded-md bg-transparent ps-2 pe-5.5 text-xs outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {SPEEDS.map((value) => (
              <option key={value} value={value}>
                {value}×
              </option>
            ))}
          </select>
          <ChevronDownIcon aria-hidden className="pointer-events-none absolute end-1.5 size-3" />
        </span>
      </div>

      <div className="mt-3">
        {view === "hive" ? (
          <HiveMap members={members} messages={messages} model={model} shown={shown} playing={playing} onOpen={onOpen} />
        ) : (
          <MentionMap members={members} messages={messages} shown={shown} onOpen={onOpen} />
        )}
      </div>

      {current ? (
        <div className="mt-3 flex min-w-0 gap-3 rounded-lg bg-muted px-3 py-2.5">
          <BeeTile name={current.agent} crown={members.some((member) => member.name === current.agent && isCoordinator(member))} size="message" />
          <div className="min-w-0 flex-1">
            <p className="flex items-baseline gap-2 text-[0.8125rem] font-semibold">
              <span className="min-w-0 truncate">@{current.agent}</span>
              <span className="ms-auto shrink-0 font-mono text-2xs font-normal text-muted-foreground">#{current.seq}</span>
            </p>
            <p className="line-clamp-3 text-[0.8125rem] break-words text-secondary-foreground">{postLine(current.text)}</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
