import { ArrowRightIcon } from "lucide-react";
import { memo, use, useMemo } from "react";
import { htmlLangTag, useDisplayLang, useT } from "~/i18n";
import { boardTime } from "~/lib/swarm";
import { cn } from "~/lib/utils";
import { MentionsContext } from "../../chat/threadContext";
import { recipientsOf } from "./boardRules";
import { BeeTile, Prose } from "./parts";
import { linkPosts } from "./postText";

const BODY_LINES = 5;
const NO_NAMES: ReadonlySet<string> = new Set();

/** Names and references to other posts read as small chips of code. */
const CHIPS = cn(
  "[&_.chat-mention]:font-mono [&_.chat-mention]:text-[0.9em]",
  '[&_a[href^="#"]]:rounded [&_a[href^="#"]]:bg-secondary [&_a[href^="#"]]:px-1 [&_a[href^="#"]]:py-px [&_a[href^="#"]]:font-mono [&_a[href^="#"]]:text-[0.9em]',
);

/** Takes plain values, so reading the board again leaves the rows it already had alone. */
export const MessageRow = memo(function MessageRow({
  seq,
  agent,
  text,
  time,
  mentions,
  coordinator,
  marked,
  onToggle,
}: {
  seq: number;
  agent: string;
  text: string;
  time: string | null;
  /** Names separated by spaces, which they cannot contain. */
  mentions: string;
  coordinator: boolean;
  /** Tinted for a moment: it has just arrived, or a reference led here. */
  marked: boolean;
  onToggle?: () => void;
}) {
  const t = useT();
  const lang = useDisplayLang();
  const context = use(MentionsContext);
  const names = context?.names ?? NO_NAMES;
  const onSelect = context?.onSelect;
  const to = recipientsOf(mentions ? mentions.split(" ") : [], agent, names);
  const at = boardTime(time);
  const body = useMemo(() => linkPosts(text, seq), [text, seq]);
  return (
    <article
      data-seq={seq}
      data-marked={marked || undefined}
      className={cn(
        "relative mt-0.5 grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 rounded-lg p-2.5 transition-colors hover:bg-muted [contain-intrinsic-size:auto_10rem] [content-visibility:auto]",
        "after:pointer-events-none after:absolute after:inset-0 after:rounded-lg after:bg-info/10 after:opacity-0 after:transition-opacity after:duration-1000 data-marked:after:opacity-100 motion-reduce:after:transition-none",
      )}
    >
      <BeeTile name={agent} crown={coordinator} size="message" />
      <div className="min-w-0">
        <div className="flex min-h-5 min-w-0 items-baseline gap-2 leading-5">
          <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5">
            {onSelect && names.has(agent) ? (
              <button
                type="button"
                aria-label={t("swarm.openMember", { name: agent })}
                onClick={() => onSelect(agent)}
                className="max-w-full truncate rounded-sm text-[0.8125rem] font-semibold outline-none hover:underline hover:underline-offset-2 focus-visible:ring-2 focus-visible:ring-ring"
              >
                @{agent}
              </button>
            ) : (
              <span className="max-w-full truncate text-[0.8125rem] font-semibold">@{agent}</span>
            )}
            {to.length > 0 ? (
              <span className="inline-flex min-w-0 flex-wrap items-baseline gap-x-1 text-xs text-muted-foreground">
                <ArrowRightIcon aria-hidden className="size-2.75 shrink-0 self-center opacity-70" />
                {to.map((name) => (
                  <span key={name}>@{name}</span>
                ))}
              </span>
            ) : null}
          </div>
          <span className="shrink-0 font-mono text-2xs whitespace-nowrap tabular-nums text-muted-foreground/80">
            #{seq}
            {at === null ? null : (
              <>
                {" · "}
                <time dateTime={new Date(at).toISOString()}>{new Date(at).toLocaleTimeString(htmlLangTag(lang), { hour: "numeric", minute: "2-digit" })}</time>
              </>
            )}
          </span>
        </div>
        <Prose text={body} lines={BODY_LINES} onToggle={onToggle} className={cn("mt-px text-secondary-foreground [&_p]:my-0!", CHIPS)} />
      </div>
    </article>
  );
});
