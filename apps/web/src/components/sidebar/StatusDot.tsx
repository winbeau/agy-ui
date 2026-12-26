import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import type { RowStatus } from "./sidebarModel";

const DOTS = {
  input: { className: "bg-warning", label: "status.awaiting_input" },
  error: { className: "bg-error", label: "status.error" },
  running: { className: "bg-muted-foreground/75 motion-safe:animate-pulse", label: "status.running" },
  unread: { className: "bg-info shadow-[0_0_0_2.5px_color-mix(in_srgb,var(--info)_20%,transparent),0_0_7px_1px_color-mix(in_srgb,var(--info)_55%,transparent)]", label: "sidebar.unread" },
} as const satisfies Record<RowStatus, unknown>;

export function StatusDot({ status }: { status: RowStatus }) {
  const t = useT();
  const { className, label } = DOTS[status];
  return <span role="img" aria-label={t(label)} title={t(label)} className={cn("size-[7px] shrink-0 rounded-full", className)} />;
}
