import { ArrowDownToLineIcon, RotateCwIcon } from "lucide-react";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { dismissUpdate, installUpdate, useUpdates } from "~/state/updates";
import { Button } from "./ui/button";
import { Dialog, DialogDescription, DialogPopup, DialogTitle, Tip } from "./ui/overlay";
import { Spinner } from "./ui/primitives";

/** In the top right corner while a newer AgyUI can be had. */
export function UpdateButton({ className }: { className?: string }) {
  const t = useT();
  const { check, stage, percent, confirm } = useUpdates();
  if (!stage && !(check?.available && check.latestVersion)) return null;
  const version = check?.latestVersion ?? "";
  const waiting = stage === "waiting";
  const busy = stage !== null && !waiting;
  const tip = waiting ? t("update.waitingHint") : check?.canAutoInstall === false ? t("update.pageHint", { version }) : t("update.hint", { version });
  const label = waiting ? t("update.restart") : stage === "downloading" ? (percent === null ? t("update.downloading") : `${percent}%`) : busy ? t("update.restarting") : t("update.button");
  return (
    <>
      <Tip label={tip} side="bottom">
        <Button
          size="xs"
          variant={stage ? "outline" : "default"}
          className={cn("shrink-0 rounded-full px-2.5 tabular-nums sm:px-2.5", className)}
          aria-label={busy || waiting ? label : `${label}: ${version}`}
          aria-disabled={busy}
          onClick={() => void installUpdate()}
        >
          {busy ? <Spinner className="size-3.5" /> : waiting ? <RotateCwIcon /> : <ArrowDownToLineIcon />}
          {label}
        </Button>
      </Tip>
      <Dialog open={confirm} onOpenChange={(open) => !open && dismissUpdate()}>
        <DialogPopup className="max-w-md">
          <div className="flex flex-col gap-4 p-5">
            <div className="flex flex-col gap-1.5 pe-8">
              <DialogTitle>{t("update.stopTitle")}</DialogTitle>
              <DialogDescription>{t("update.stopBody")}</DialogDescription>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={dismissUpdate}>
                {t("update.later")}
              </Button>
              <Button variant="destructive" onClick={() => void installUpdate(true)}>
                {t("update.stopConfirm")}
              </Button>
            </div>
          </div>
        </DialogPopup>
      </Dialog>
    </>
  );
}
