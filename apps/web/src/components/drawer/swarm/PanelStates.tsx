import { CircleAlertIcon } from "lucide-react";
import { useState } from "react";
import { useT } from "~/i18n";
import { Button } from "../../ui/button";
import { Spinner } from "../../ui/primitives";

export function PanelSkeleton() {
  const t = useT();
  return (
    <div role="status" aria-label={t("common.loading")} className="flex flex-col gap-5 px-4 pt-4 motion-safe:animate-pulse">
      {["w-1/2", "w-4/5", "w-3/5"].map((width) => (
        <div key={width} className="flex gap-2.5">
          <span className="size-7 shrink-0 rounded-full bg-secondary" />
          <span className="flex min-w-0 flex-1 flex-col gap-2 pt-1">
            <span className="h-3 w-24 rounded bg-secondary" />
            <span className="h-3 rounded bg-secondary" />
            <span className={`h-3 rounded bg-secondary ${width}`} />
          </span>
        </div>
      ))}
    </div>
  );
}

/** A strip above whatever could be read before. */
export function PanelError({ message, onRetry }: { message: string; onRetry: () => Promise<void> }) {
  const t = useT();
  const [retrying, setRetrying] = useState(false);
  const retry = () => {
    setRetrying(true);
    void onRetry().finally(() => setRetrying(false));
  };
  return (
    <div role="alert" className="flex shrink-0 items-start gap-2 border-b bg-error-surface px-4 py-2 text-sm">
      <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-error-foreground" />
      <div className="min-w-0 flex-1">
        <p className="text-error-foreground">{t("swarm.failed")}</p>
        <p className="text-xs break-words text-muted-foreground">{message}</p>
      </div>
      <Button size="xs" variant="outline" disabled={retrying} onClick={retry}>
        {retrying ? <Spinner /> : null}
        {t("common.retry")}
      </Button>
    </div>
  );
}
