import { ChevronRightIcon } from "lucide-react";
import { memo, useId, useState } from "react";
import type { ItemOf } from "~/api/types";
import { useT } from "~/i18n";
import { formatDuration } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useStore } from "~/state/store";
import { useNow } from "../hooks";
import { Markdown } from "./Markdown";
import { WorkLogRow } from "./WorkLog";

/** The agent writes a summary of the conversation, to go on with that in place of all it has read. */
export function CompactingRow({ since }: { since: number }) {
  const t = useT();
  const remote = useStore((s) => !!s.app?.remoteClient);
  const now = useNow(1000);
  const [startedAt] = useState(() => (remote ? Date.now() : Math.min(Date.now(), since)));
  return (
    <WorkLogRow
      label={<span className="live-tool-shine">{t("compaction.running")}</span>}
      status={<span className="shrink-0 tabular-nums">{formatDuration(Math.max(0, now - startedAt))}</span>}
    />
  );
}

/** Where the agent went on with a summary of what is above: a divider that opens on it. */
export const CompactionRow = memo(function CompactionRow({ item }: { item: ItemOf<"compaction"> }) {
  const t = useT();
  const summaryId = useId();
  const [open, setOpen] = useState(false);
  const label = t(item.status === "completed" ? "compaction.done" : "compaction.failed");
  const summary = item.summary?.trim();
  return (
    <div data-compaction={item.status}>
      <div className="flex min-h-7 items-center gap-3 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
        {summary ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={summaryId}
            onClick={() => setOpen(!open)}
            className="flex cursor-pointer items-center gap-1 rounded-md px-1 py-1 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {label}
            <ChevronRightIcon className={cn("size-3.5 transition-transform", open && "rotate-90")} />
          </button>
        ) : (
          <span>{label}</span>
        )}
      </div>
      {summary && open ? (
        <div id={summaryId} className="mt-1 max-h-96 overflow-auto rounded-lg border border-card-border bg-card px-3 py-2 text-sm [&_.chat-markdown]:text-secondary-foreground">
          <Markdown text={summary} />
        </div>
      ) : null}
    </div>
  );
});
