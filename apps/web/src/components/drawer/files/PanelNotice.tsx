import { RefreshCwIcon } from "lucide-react";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { Button } from "../../ui/button";

/** What a panel says instead of content, or above it: a read that failed or a list without entries. */
export function PanelNotice({ title, detail, onRetry, className }: { title: string; detail?: string | null; onRetry?: () => void; className?: string }) {
  const t = useT();
  return (
    <div role={onRetry ? "alert" : undefined} className={cn("flex flex-col items-center gap-1 px-6 py-10 text-center", className)}>
      <p className="max-w-sm text-sm text-secondary-foreground">{title}</p>
      {detail ? <p className="max-w-sm break-words text-xs text-muted-foreground">{detail}</p> : null}
      {onRetry ? (
        <Button size="xs" variant="outline" className="mt-2" onClick={onRetry}>
          <RefreshCwIcon />
          {t("common.retry")}
        </Button>
      ) : null}
    </div>
  );
}

const SKELETON_WIDTHS = ["w-2/5", "w-3/5", "w-1/2", "w-1/3", "w-3/5", "w-2/5"];

export function PanelSkeleton({ className }: { className?: string }) {
  const t = useT();
  return (
    <div role="status" aria-label={t("common.loading")} className={cn("flex animate-pulse flex-col gap-4 px-4 py-4 motion-reduce:animate-none", className)}>
      {SKELETON_WIDTHS.map((width, index) => (
        <div key={index} className={cn("h-3 rounded bg-muted", width)} />
      ))}
    </div>
  );
}
