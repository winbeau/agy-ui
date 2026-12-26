import { WaypointsIcon } from "lucide-react";
import { useEffect, useState } from "react";
import type { ConnectionStatus } from "~/api/protocol";
import { useT } from "~/i18n";
import { relativeTime } from "~/lib/format";
import { primaryThreadId } from "~/lib/primaryAgent";
import { isSwarmLive } from "~/lib/swarm";
import { actions } from "~/state/store";
import { refreshSwarms, useSwarms } from "~/state/swarm";
import { useNow } from "../../hooks";
import { PanelError, PanelSkeleton } from "./PanelStates";
import { LiveDot } from "./parts";

const RECENT = 5;

function openSwarm(sessionId: string) {
  actions.navigate({ view: "thread", threadId: primaryThreadId(sessionId) });
  actions.openPanel({ kind: "swarm" });
}

export function NoSwarm({ connection }: { connection: ConnectionStatus }) {
  const t = useT();
  const now = useNow(30_000);
  const list = useSwarms((s) => s.list);
  const error = useSwarms((s) => s.listError);
  const [checked, setChecked] = useState(list.length > 0);

  /** Until the list was read once, an empty one does not mean there is no swarm. */
  useEffect(() => {
    if (checked || connection !== "open") return;
    let current = true;
    void refreshSwarms().then(() => current && setChecked(true));
    return () => {
      current = false;
    };
  }, [checked, connection]);

  if (!checked) return <PanelSkeleton />;
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      {error ? <PanelError message={error} onRetry={refreshSwarms} /> : null}
      <div className="flex flex-col items-center gap-1 px-8 pt-16 pb-8 text-center">
        <WaypointsIcon aria-hidden className="mb-2 size-6 text-muted-foreground/60" />
        <h2 className="text-sm font-medium">{t("swarm.empty")}</h2>
        <p className="max-w-72 text-sm text-balance text-muted-foreground">{t("swarm.emptyHint")}</p>
      </div>
      {list.length > 0 ? (
        <section className="mx-auto w-full max-w-md px-4 pb-8">
          <h3 className="px-2 pb-1 text-xs font-medium text-muted-foreground">{t("swarm.recent")}</h3>
          {list.slice(0, RECENT).map((swarm) => (
            <button
              key={swarm.sessionId}
              type="button"
              onClick={() => openSwarm(swarm.sessionId)}
              className="flex h-8 w-full min-w-0 items-center gap-2.5 rounded-lg px-2 text-start outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              <LiveDot live={isSwarmLive(swarm, now)} />
              <span className="min-w-0 flex-1 truncate text-sm">{swarm.title}</span>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{relativeTime(swarm.updatedAt, t, now)}</span>
            </button>
          ))}
        </section>
      ) : null}
    </div>
  );
}
