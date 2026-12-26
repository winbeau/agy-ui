import { memo } from "react";
import type { SwarmSummary } from "~/api/types";
import { useT } from "~/i18n";
import { relativeTime } from "~/lib/format";
import { primaryThreadId } from "~/lib/primaryAgent";
import { cn } from "~/lib/utils";
import { actions } from "~/state/store";
import { refreshSwarms } from "~/state/swarm";

const rowClass =
  "ms-5 my-px flex h-[30px] w-[calc(100%-20px)] items-center gap-2 rounded-lg ps-2.5 pe-2 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

export const SwarmRow = memo(function SwarmRow({ swarm, live, clock, active }: { swarm: SwarmSummary; live: boolean; clock: number; active: boolean }) {
  const t = useT();
  const title = swarm.title || swarm.swarmId;
  const members = t("swarm.activeMembers", { n: swarm.activeCount });
  return (
    <button
      type="button"
      aria-current={active ? "true" : undefined}
      title={title}
      onClick={() => {
        actions.navigate({ view: "thread", threadId: primaryThreadId(swarm.sessionId) });
        actions.openPanel({ kind: "swarm" });
      }}
      className={cn(
        rowClass,
        active ? "bg-sidebar-row-active text-foreground" : "text-secondary-foreground hover:bg-sidebar-row-hover hover:text-foreground",
      )}
    >
      <span className="min-w-0 flex-1 truncate">{title}</span>
      {live ? (
        <span role="img" aria-label={members} title={members} className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
          <span className="size-[7px] rounded-full bg-success" />
          {swarm.activeCount}
        </span>
      ) : (
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{relativeTime(swarm.updatedAt, t, clock)}</span>
      )}
    </button>
  );
});

export function SwarmErrorRow({ message }: { message: string }) {
  const t = useT();
  return (
    <button type="button" title={message} onClick={() => void refreshSwarms()} className={cn(rowClass, "group/error text-muted-foreground hover:bg-sidebar-row-hover")}>
      <span className="min-w-0 flex-1 truncate">{t("swarm.failed")}</span>
      <span className="shrink-0 text-xs opacity-0 group-hover/error:opacity-100 group-focus-visible/error:opacity-100 pointer-coarse:opacity-100">{t("common.retry")}</span>
    </button>
  );
}
