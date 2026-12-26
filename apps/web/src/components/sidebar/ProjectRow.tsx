import { FolderIcon, FolderOpenIcon, FolderXIcon, PlusIcon } from "lucide-react";
import { memo } from "react";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { actions } from "~/state/store";
import { RowButton, RowMenuButton } from "./RowActions";
import type { ProjectRef, RowStatus } from "./sidebarModel";
import { StatusDot } from "./StatusDot";

export const ProjectRow = memo(function ProjectRow({
  project,
  suffix,
  collapsed,
  status,
  menuOpen,
}: {
  project: ProjectRef;
  suffix?: string;
  collapsed: boolean;
  status: RowStatus | null;
  menuOpen: boolean;
}) {
  const t = useT();
  // Threads outside any listed folder share one row that stands for no folder.
  const real = project.path !== "";
  const Icon = !project.exists ? FolderXIcon : collapsed ? FolderIcon : FolderOpenIcon;
  return (
    <div data-menu-open={menuOpen || undefined} className="group/project relative h-8 py-px">
      <button
        type="button"
        aria-expanded={!collapsed}
        onClick={() => actions.toggleProject(project.path, collapsed)}
        title={project.path || undefined}
        className={cn(
          "flex size-full items-center gap-1.5 rounded-lg px-2 text-start text-sm text-muted-foreground outline-none group-hover/project:bg-sidebar-row-hover group-hover/project:text-secondary-foreground group-data-menu-open/project:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          real &&
            (project.exists
              ? "group-hover/project:pe-14 group-has-[:focus-visible]/project:pe-14 group-data-menu-open/project:pe-14 pointer-coarse:pe-9"
              : "group-hover/project:pe-9 group-has-[:focus-visible]/project:pe-9 group-data-menu-open/project:pe-9 pointer-coarse:pe-9"),
          project.hidden && "opacity-60",
        )}
      >
        <Icon className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">
          {project.name}
          {suffix ? <span className="ms-1.5 text-xs opacity-80">{suffix}</span> : null}
        </span>
        {status ? <StatusDot status={status} /> : null}
      </button>
      {real ? (
        <span className="absolute end-1 top-1 hidden group-hover/project:flex group-has-[:focus-visible]/project:flex group-data-menu-open/project:flex pointer-coarse:flex">
          <RowMenuButton open={menuOpen} />
          {project.exists ? (
            <RowButton
              label={t("sidebar.newThreadIn", { name: project.name })}
              className="pointer-coarse:hidden"
              onClick={() => actions.navigate({ view: "new", projectPath: project.path, agentId: null })}
            >
              <PlusIcon />
            </RowButton>
          ) : null}
        </span>
      ) : null}
    </div>
  );
});
