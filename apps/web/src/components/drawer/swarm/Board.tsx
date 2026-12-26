import { ArrowDownIcon, AtSignIcon, ChevronDownIcon, ListFilterIcon, type LucideIcon, PenLineIcon, SearchIcon } from "lucide-react";
import { Fragment, memo, type MouseEvent, type RefObject, useDeferredValue, useEffect, useId, useMemo, useState } from "react";
import type { SwarmMessage, SwarmSnapshot } from "~/api/types";
import { htmlLangTag, useDisplayLang, useT } from "~/i18n";
import { type BoardFilter, filterMessages, NO_FILTER } from "~/lib/swarm";
import { cn } from "~/lib/utils";
import { Button } from "../../ui/button";
import { Tip } from "../../ui/overlay";
import { Spinner, Switch } from "../../ui/primitives";
import { countAfter, dayBreaks } from "./boardRules";
import { MessageRow } from "./MessageRow";
import { isCoordinator } from "./overviewModel";
import { PAGE } from "./parts";
import { useBoardScroll } from "./useBoardScroll";
import { useEarlierMessages } from "./useEarlierMessages";
import { type ReadingPlace, useViewState, viewOf } from "./viewMemory";

/** Rows in the first frame; the rest follow without blocking it. */
const FIRST_ROWS = 24;
const MARK_MS = 1600;

function firstRows(messages: SwarmMessage[], place: ReadingPlace | null) {
  const anchor = place ? messages.findIndex((message) => message.seq === place.anchor.seq) : -1;
  return messages.slice(Math.max(0, Math.min(messages.length - FIRST_ROWS, anchor < 0 ? messages.length : anchor - 2)));
}

export function Board({ board }: { board: SwarmSnapshot }) {
  const t = useT();
  const { sessionId, messages, lastSeq } = board;
  const [start] = useState(() => viewOf(sessionId).place);
  const [filter, setFilter] = useViewState(sessionId, "filter");
  const [filtersOpen, setFiltersOpen] = useViewState(sessionId, "filtersOpen");
  const [follow, setFollow] = useViewState(sessionId, "follow");
  const filtersId = useId();

  const narrowed = !!filter.from || !!filter.to;
  const filtering = narrowed || filter.query.trim() !== "";
  /** A post that a reference points to and that is not on screen yet. */
  const [target, setTarget] = useState<number | null>(null);
  const { loading, missing, loadEarlier } = useEarlierMessages(board, filtering || target !== null);

  const matches = useMemo(() => filterMessages(messages, filter), [messages, filter]);
  const [initial] = useState(() => firstRows(matches, start));
  const shown = useDeferredValue(matches, initial);

  const [settled, setSettled] = useState(lastSeq);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(lastSeq), MARK_MS);
    return () => clearTimeout(timer);
  }, [lastSeq]);

  const scroll = useBoardScroll(sessionId, { lastSeq: shown.at(-1)?.seq ?? 0, follow, start });

  const [found, setFound] = useState<number | null>(null);
  const { goTo } = scroll;
  useEffect(() => {
    if (target === null) return;
    if (shown.some((message) => message.seq === target)) {
      goTo(target);
      setFound(target);
      setTarget(null);
    } else if (!missing && shown === matches) {
      setTarget(null);
    }
  }, [target, shown, matches, missing, goTo]);
  useEffect(() => {
    if (found === null) return;
    const timer = setTimeout(() => setFound(null), MARK_MS);
    return () => clearTimeout(timer);
  }, [found]);

  const follows = (event: MouseEvent<HTMLElement>) => {
    const seq = /^#(\d+)$/.exec((event.target as Element).closest("a")?.getAttribute("href") ?? "")?.[1];
    if (!seq) return;
    event.preventDefault();
    if (!matches.some((message) => message.seq === Number(seq))) setFilter(NO_FILTER);
    setTarget(Number(seq));
  };

  const coordinator = board.members.find(isCoordinator)?.name ?? "coordinator";
  const unseen = scroll.seen === null ? 0 : countAfter(shown, scroll.seen);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className={cn(PAGE, "flex shrink-0 flex-col gap-2 px-4 py-3")}>
        <div className="flex items-center gap-1">
          <label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg bg-muted px-2.5 text-muted-foreground focus-within:ring-2 focus-within:ring-ring/40">
            {loading && filtering ? <Spinner className="size-3.5 shrink-0" /> : <SearchIcon className="size-3.5 shrink-0" />}
            <input
              type="search"
              value={filter.query}
              onChange={(event) => setFilter({ ...filter, query: event.target.value })}
              placeholder={t("swarm.search")}
              aria-label={t("swarm.search")}
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 bg-transparent text-base text-foreground outline-none placeholder:text-placeholder sm:text-[0.8125rem]"
            />
          </label>
          <Tip label={t("swarm.filters")}>
            <Button
              size="icon"
              variant="ghost-muted"
              aria-label={t("swarm.filters")}
              aria-expanded={filtersOpen}
              aria-controls={filtersId}
              onClick={() => setFiltersOpen(!filtersOpen)}
              className={cn("sm:size-8", filtersOpen && "bg-accent text-foreground")}
            >
              <ListFilterIcon />
              {narrowed ? <span aria-hidden className="absolute end-1.5 top-1.5 size-1.5 rounded-full bg-primary ring-2 ring-background" /> : null}
            </Button>
          </Tip>
        </div>
        {filtersOpen ? (
          <div id={filtersId} className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
            <Filters board={board} filter={filter} onChange={setFilter} />
            <label className="ms-auto flex h-7 cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              {t("swarm.follow")}
              <Switch checked={follow} onCheckedChange={setFollow} aria-label={t("swarm.follow")} className="sm:[--thumb-size:--spacing(3.5)]" />
            </label>
          </div>
        ) : null}
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scroll.view}
          onScroll={scroll.onScroll}
          role="log"
          aria-live="off"
          aria-label={t("swarm.board")}
          aria-busy={loading}
          tabIndex={0}
          className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto outline-none [overflow-anchor:none] focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset"
        >
          <div ref={scroll.page} onClick={follows} className={cn(PAGE, "px-1.5 pb-4")}>
            {missing ? (
              <div className="flex justify-center py-2">
                <Button size="xs" variant="secondary" disabled={loading} onClick={loadEarlier}>
                  {loading ? <Spinner /> : null}
                  {t("swarm.earlier")}
                </Button>
              </div>
            ) : null}
            <MessageList rows={scroll.rows} messages={shown} settled={settled} found={found} coordinator={coordinator} onToggle={scroll.release} />
            {shown.length === 0 && !loading ? (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">{t(filtering ? "swarm.noMatches" : "swarm.noMessages")}</p>
            ) : null}
          </div>
        </div>
        {scroll.seen !== null && (unseen > 0 || scroll.far) ? (
          <button
            type="button"
            onClick={scroll.toLatest}
            className="absolute bottom-3 left-1/2 flex h-7 -translate-x-1/2 items-center gap-1.5 rounded-full border border-card-border bg-card px-3 text-xs font-medium shadow-raised outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowDownIcon className="size-3.5 text-muted-foreground" />
            {t("swarm.latest")}
            {unseen > 0 ? <span className="tabular-nums text-info-foreground">{unseen}</span> : null}
          </button>
        ) : null}
      </div>
    </div>
  );
}

const MessageList = memo(function MessageList({
  rows,
  messages,
  settled,
  found,
  coordinator,
  onToggle,
}: {
  rows: RefObject<HTMLDivElement | null>;
  messages: SwarmMessage[];
  settled: number;
  found: number | null;
  coordinator: string;
  onToggle: () => void;
}) {
  const days = useMemo(() => dayBreaks(messages, Date.now()), [messages]);
  return (
    <div ref={rows}>
      {messages.map((message, index) => (
        <Fragment key={message.seq}>
          {days[index] ? <DayDivider time={days[index]!} /> : null}
          <MessageRow
            seq={message.seq}
            agent={message.agent}
            text={message.text}
            time={message.time}
            mentions={message.mentions.join(" ")}
            coordinator={message.agent === coordinator}
            marked={message.seq > settled || message.seq === found}
            onToggle={onToggle}
          />
        </Fragment>
      ))}
    </div>
  );
});

function DayDivider({ time }: { time: number }) {
  const lang = useDisplayLang();
  const date = new Date(time);
  const year = date.getFullYear() === new Date().getFullYear() ? {} : ({ year: "numeric" } as const);
  return (
    <div role="separator" className="flex items-center gap-3 px-2.5 pt-4 pb-2 text-2xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
      {date.toLocaleDateString(htmlLangTag(lang), { weekday: "short", month: "short", day: "numeric", ...year })}
    </div>
  );
}

function Filters({ board, filter, onChange }: { board: SwarmSnapshot; filter: BoardFilter; onChange: (filter: BoardFilter) => void }) {
  const t = useT();
  const { members, messages } = board;
  const authors = useMemo(() => [...new Set([...members.map((member) => member.name), ...messages.map((message) => message.agent)])], [members, messages]);
  return (
    <>
      <Picker icon={PenLineIcon} anyone={t("swarm.fromAnyone")} label={(name) => t("swarm.from", { name })} value={filter.from} names={authors} onChange={(from) => onChange({ ...filter, from })} />
      <Picker icon={AtSignIcon} anyone={t("swarm.toAnyone")} label={(name) => t("swarm.to", { name })} value={filter.to} names={members.map((member) => member.name)} onChange={(to) => onChange({ ...filter, to })} />
    </>
  );
}

function Picker({ icon: Icon, anyone, label, value, names, onChange }: { icon: LucideIcon; anyone: string; label: (name: string) => string; value: string; names: string[]; onChange: (name: string) => void }) {
  return (
    <span className={cn("relative inline-flex min-w-0 items-center text-muted-foreground", value && "text-foreground")}>
      <Icon aria-hidden className="pointer-events-none absolute start-2 size-3.5" />
      <select
        aria-label={value ? label(value) : anyone}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-7 max-w-44 min-w-0 cursor-pointer appearance-none truncate rounded-lg bg-transparent ps-7 pe-6 text-xs outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <option value="">{anyone}</option>
        {names.map((name) => (
          <option key={name} value={name}>
            {name === value ? label(name) : name}
          </option>
        ))}
      </select>
      <ChevronDownIcon aria-hidden className="pointer-events-none absolute end-1.5 size-3" />
    </span>
  );
}
