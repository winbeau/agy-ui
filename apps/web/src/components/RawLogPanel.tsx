import { ArrowLeftIcon, CopyIcon, RefreshCwIcon } from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { client } from "~/api/client";
import type { RawEntry } from "~/api/types";
import { htmlLangTag, useLang, useT } from "~/i18n";
import { clockTime } from "~/lib/format";
import { cn, copyText } from "~/lib/utils";
import { useStore } from "~/state/store";
import { errorMessage, toast } from "~/state/toast";
import { Button } from "./ui/button";
import { Tip } from "./ui/overlay";
import { Spinner } from "./ui/primitives";
import { DrawerHeader } from "./drawer/DrawerHeader";
import { PanelNotice } from "./drawer/files/PanelNotice";

type Direction = RawEntry["direction"];
const DIRECTIONS: Direction[] = ["spawn", "sent", "received", "stderr"];

const directionClass: Record<Direction, string> = {
  sent: "bg-info/10 text-info-foreground",
  received: "bg-success/10 text-success-foreground",
  stderr: "bg-warning/10 text-warning-foreground",
  spawn: "bg-foreground/8 text-foreground",
};

const RawLine = memo(function RawLine({ entry }: { entry: RawEntry }) {
  const t = useT();
  const lang = useLang();
  return (
    <div className="group/raw flex gap-2 border-b border-border/60 px-3 py-1.5 hover:bg-accent/50">
      <div className="flex w-[5.75rem] shrink-0 flex-col items-start gap-1">
        <span className="tabular-nums text-muted-foreground">{clockTime(entry.ts, true, htmlLangTag(lang))}</span>
        <span className={cn("rounded px-1 py-px text-[10px] font-medium uppercase tracking-wide", directionClass[entry.direction])}>
          {t(`raw.dir.${entry.direction}`)}
        </span>
      </div>
      <pre className="min-w-0 flex-1 whitespace-pre-wrap break-all text-foreground/90 select-text">{entry.text}</pre>
      <button
        type="button"
        aria-label={t("common.copy")}
        onClick={() => void copyText(entry.text).then(() => toast.success(t("common.copied")))}
        className="flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 hover:bg-accent hover:text-foreground group-hover/raw:opacity-100 pointer-coarse:opacity-100"
      >
        <CopyIcon className="size-3" />
      </button>
    </div>
  );
});

/** The wire log: the evidence that Verre forwards exactly what the user typed and nothing else. */
export function RawLogPanel({ threadId, onBack }: { threadId: string; onBack: () => void }) {
  const t = useT();
  const [entries, setEntries] = useState<RawEntry[] | null>(null);
  const [filter, setFilter] = useState<Direction | null>(null);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const version = useStore((s) => `${s.open[threadId]?.items.length ?? 0}:${s.open[threadId]?.summary.status ?? ""}`);
  const listRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await client().request("threads.raw", { threadId, limit: 2000 });
      setEntries(result.entries);
      setFailure(null);
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setLoading(false);
    }
  }, [threadId]);

  useEffect(() => {
    setEntries(null);
  }, [threadId]);

  useEffect(() => {
    const handle = setTimeout(() => void load(), 150);
    return () => clearTimeout(handle);
  }, [load, version]);

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [entries]);

  const shown = (entries ?? []).filter((entry) => !filter || entry.direction === filter);
  return (
    <>
      <DrawerHeader className="gap-1 ps-2">
        <Tip label={t("files.back")}>
          <Button size="icon-sm" variant="ghost-muted" aria-label={t("files.back")} onClick={onBack}>
            <ArrowLeftIcon />
          </Button>
        </Tip>
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
          {[null, ...DIRECTIONS].map((direction) => (
            <button
              key={direction ?? "all"}
              type="button"
              aria-pressed={filter === direction}
              onClick={() => setFilter(direction)}
              className={cn(
                "h-6 shrink-0 rounded-md px-2 text-xs font-medium text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                filter === direction && "bg-accent text-foreground",
              )}
            >
              {direction ? t(`raw.dir.${direction}`) : t("raw.filterAll")}
            </button>
          ))}
        </div>
        <span className="ms-auto shrink-0 ps-1 text-xs tabular-nums text-muted-foreground @max-[26rem]:hidden">{t("raw.entries", { n: shown.length })}</span>
        <Tip label={t("raw.refresh")}>
          <Button size="icon-sm" variant="ghost-muted" aria-label={t("raw.refresh")} className="@max-[26rem]:ms-auto" onClick={() => void load()}>
            {loading ? <Spinner className="size-3.5" /> : <RefreshCwIcon />}
          </Button>
        </Tip>
        <Tip label={t("raw.copyAll")}>
          <Button
            size="icon-sm"
            variant="ghost-muted"
            aria-label={t("raw.copyAll")}
            disabled={shown.length === 0}
            onClick={() =>
              void copyText(shown.map((entry) => JSON.stringify(entry)).join("\n")).then((ok) => ok && toast.success(t("common.copied")))
            }
          >
            <CopyIcon />
          </Button>
        </Tip>
      </DrawerHeader>
      {failure ? <PanelNotice title={failure} onRetry={() => void load()} className={cn(entries && "border-b py-3")} /> : null}
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto font-mono text-[11.5px] leading-relaxed">
        {entries === null ? (
          failure ? null : (
            <div className="flex justify-center py-10">
              <Spinner className="text-muted-foreground" />
            </div>
          )
        ) : entries.length === 0 ? (
          <p className="px-4 py-10 text-center font-sans text-sm text-muted-foreground">{t("raw.empty")}</p>
        ) : (
          <>
            {entries[0]?.direction !== "spawn" ? (
              <p className="border-b px-4 py-2 font-sans text-xs text-muted-foreground">{t("raw.dropped")}</p>
            ) : null}
            {shown.map((entry, index) => <RawLine key={`${entry.ts}-${index}`} entry={entry} />)}
          </>
        )}
      </div>
    </>
  );
}
