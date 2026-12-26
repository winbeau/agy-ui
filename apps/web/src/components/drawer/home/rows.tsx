import {
  BracesIcon,
  CircleCheckIcon,
  CircleXIcon,
  FileTextIcon,
  ImageIcon,
  type LucideIcon,
  SquareTerminalIcon,
  TimerIcon,
} from "lucide-react";
import { type ComponentType, memo, useId, useState } from "react";
import type { BackgroundTask, SwarmArtifact, ThreadSummary } from "~/api/types";
import { type MessageKey, useT } from "~/i18n";
import { docTitle } from "~/lib/docTitle";
import { formatDuration, startTime } from "~/lib/format";
import { cn } from "~/lib/utils";
import { actions } from "~/state/store";
import { Spinner } from "../../ui/primitives";
import { type ArtifactKind, artifactKind } from "../artifacts/artifactModel";

const ROW =
  "flex h-9 w-full min-w-0 cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** One 36px line of the new tab page and the overview card: an icon and a name. */
export function HomeRow({
  icon,
  label,
  detail,
  strong,
  className,
  ...props
}: {
  icon: ComponentType<{ className?: string }> | "running";
  label: string;
  detail?: React.ReactNode;
  /** For the panels themselves, whose icons stand out from those of the lists below. */
  strong?: boolean;
} & Omit<React.ComponentProps<"button">, "children">) {
  const Icon = icon === "running" ? null : icon;
  return (
    <button type="button" data-entry {...props} className={cn(ROW, className)}>
      {Icon ? <Icon className={cn("size-4 shrink-0", !strong && "text-muted-foreground")} /> : <Spinner className="shrink-0 text-muted-foreground" />}
      <span className={cn("truncate", detail ? "max-w-[70%] shrink-0" : "min-w-0 flex-1")}>{label}</span>
      {detail ? <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{detail}</span> : null}
    </button>
  );
}

/** How many entries a section has, beside its heading. */
export function CountPill({ count }: { count: number }) {
  return <span className="rounded-full bg-muted px-1.5 text-2xs leading-4 font-medium tabular-nums text-secondary-foreground">{count}</span>;
}

const ARTIFACT_ICON: Record<ArtifactKind, LucideIcon> = { document: FileTextIcon, image: ImageIcon, data: BracesIcon };

export function artifactIcon(artifact: SwarmArtifact) {
  return ARTIFACT_ICON[artifactKind(artifact)];
}

/** Opens an artifact as its own tab. `path` names it when it belongs to another conversation. */
export const ArtifactRow = memo(function ArtifactRow({ artifact, path = artifact.relPath, className }: { artifact: SwarmArtifact; path?: string; className?: string }) {
  return (
    <HomeRow
      icon={artifactIcon(artifact)}
      label={docTitle(artifact.name)}
      title={artifact.relPath}
      className={className}
      onClick={() => actions.openPanel({ kind: "artifact", path })}
    />
  );
});

export const SubagentRow = memo(function SubagentRow({ thread, className }: { thread: ThreadSummary; className?: string }) {
  return (
    <HomeRow
      icon={thread.status === "running" ? "running" : thread.status === "error" ? CircleXIcon : CircleCheckIcon}
      label={thread.title}
      title={thread.title}
      className={className}
      onClick={() => actions.openChildDrawer(thread.id)}
    />
  );
});

const TASK_STATUS: Record<string, MessageKey> = {
  running: "task.running",
  done: "task.done",
  failed: "task.failed",
  cancelled: "task.cancelled",
};

function taskIcon({ kind, status }: BackgroundTask): LucideIcon | "running" {
  if (status === "running") return "running";
  if (status === "failed" || status === "cancelled") return CircleXIcon;
  return kind === "timer" ? TimerIcon : SquareTerminalIcon;
}

/** A background task. Its command and the end of its output open under the row. */
export const BackgroundTaskRow = memo(function BackgroundTaskRow({ task, className }: { task: BackgroundTask; className?: string }) {
  const [open, setOpen] = useState(false);
  const detailId = useId();
  return (
    <div>
      <HomeRow
        icon={taskIcon(task)}
        label={task.title}
        title={task.title}
        aria-expanded={open}
        aria-controls={open ? detailId : undefined}
        className={className}
        onClick={() => setOpen(!open)}
      />
      {open ? <TaskDetail id={detailId} task={task} /> : null}
    </div>
  );
});

function TaskDetail({ id, task }: { id: string; task: BackgroundTask }) {
  const t = useT();
  const { status, command, startedAt, endedAt, output } = task;
  const label = TASK_STATUS[status];
  const facts = [label ? t(label) : status, startedAt ? startTime(startedAt) : "", startedAt && endedAt ? formatDuration(endedAt - startedAt) : ""];
  return (
    <div id={id} className="mt-0.5 mb-2 ms-9 me-1 overflow-hidden rounded-lg border bg-muted/50 text-xs">
      <p className="px-3 py-1.5 text-muted-foreground tabular-nums">{facts.filter(Boolean).join(" · ")}</p>
      {command ? <pre className="max-h-32 overflow-auto border-t px-3 py-2 font-mono whitespace-pre-wrap break-words select-text">{command}</pre> : null}
      {output ? (
        <pre
          ref={(node) => {
            if (node) node.scrollTop = node.scrollHeight;
          }}
          className="max-h-56 overflow-auto border-t px-3 py-2 font-mono whitespace-pre-wrap break-words text-secondary-foreground select-text"
        >
          {output}
        </pre>
      ) : null}
    </div>
  );
}
