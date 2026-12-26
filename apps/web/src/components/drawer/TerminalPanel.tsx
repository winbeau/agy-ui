import { useEffect, useRef } from "react";
import { useT } from "~/i18n";
import { useStore } from "~/state/store";
import { Button } from "../ui/button";
import { Spinner } from "../ui/primitives";
import { DrawerHeader } from "./DrawerHeader";
import { PanelNotice } from "./files/PanelNotice";
import { SelectionButtons } from "./terminal/SelectionButtons";
import { attachTerminal, hideSelection, restartTerminal, useTerminal } from "./terminal/sessions";

/** A shell on this computer. Leaving the tab only takes the screen away; closing it ends the shell. */
export function TerminalPanel({ id, cwd }: { id: string; cwd: string }) {
  const t = useT();
  const remote = useStore((s) => s.app?.remoteClient ?? false);
  const { phase, shell, error, code, selection } = useTerminal(id);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => (remote ? undefined : attachTerminal(id, cwd, ref.current!)), [id, cwd, remote]);
  if (remote) return <PanelNotice title={t("terminal.remote")} />;
  return (
    <>
      <DrawerHeader className="ps-3">
        <span className="min-w-0 flex-1 truncate text-sm font-semibold" title={cwd}>
          {shell ?? t("panel.terminal")}
        </span>
        {phase === "connecting" ? <Spinner className="me-2 size-3.5 shrink-0 text-muted-foreground" aria-label={t("common.loading")} /> : null}
      </DrawerHeader>
      <div className="relative min-h-0 flex-1">
        <div ref={ref} onPointerDown={() => hideSelection(id)} className="absolute inset-y-2 start-3 end-0" />
        {selection ? <SelectionButtons id={id} selection={selection} screenRef={ref} /> : null}
        {phase === "failed" ? (
          <div className="absolute inset-0 bg-background">
            <PanelNotice title={t("terminal.failed")} detail={error} onRetry={() => restartTerminal(id)} />
          </div>
        ) : null}
      </div>
      {phase === "ended" ? (
        <div role="status" className="flex h-10 shrink-0 items-center gap-2 border-t ps-3 pe-2 text-sm text-muted-foreground">
          <span className="min-w-0 flex-1 truncate">{code === null ? t("terminal.lost") : t("terminal.ended", { code })}</span>
          <Button size="sm" variant="ghost" onClick={() => restartTerminal(id)}>
            {t("terminal.restart")}
          </Button>
        </div>
      ) : null}
    </>
  );
}
