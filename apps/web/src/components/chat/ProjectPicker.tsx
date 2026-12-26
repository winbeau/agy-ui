import { Combobox } from "@base-ui/react/combobox";
import { CheckIcon, ChevronDownIcon, FolderIcon, FolderMinusIcon, FolderPlusIcon, FolderXIcon, type LucideIcon, SearchIcon } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import type { Project } from "~/api/types";
import { useT } from "~/i18n";
import { basename, samePath, tildePath } from "~/lib/format";
import { cn } from "~/lib/utils";
import { useCanManageHost } from "~/state/store";
import { composerControlClass } from "./OptionPicker";

const DAY = 86_400_000;

type PickerOption = { key: string; label: string; project: Project };

type PickerGroup = {
  value: string;
  label?: string;
  separator?: boolean;
  items: PickerOption[];
};

export function projectActivityAt(project: Project): number | null {
  return project.threadCount === 0 ? project.lastActivityAt : project.lastRootActivityAt;
}

/** Project folder for a new conversation, or none. */
export function ProjectPicker({
  projects,
  allProjects,
  value,
  home,
  activityDays,
  onChange,
  onAddFolder,
}: {
  projects: Project[];
  allProjects?: Project[];
  value: string | null;
  home: string | null | undefined;
  activityDays: number;
  onChange: (path: string | null) => void;
  onAddFolder: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [openedAt, setOpenedAt] = useState(() => Date.now());
  const remoteClient = !useCanManageHost();

  const current = useMemo(() => {
    if (!value) return undefined;
    return projects.find((project) => samePath(project.path, value)) ?? allProjects?.find((project) => samePath(project.path, value));
  }, [projects, allProjects, value]);

  const currentName = value ? (current?.name ?? (basename(value) || tildePath(value, home))) : t("new.noProject");
  const projectOptions = useMemo<PickerOption[]>(
    () => projects.map((project) => ({ key: project.path, label: project.name, project })),
    [projects],
  );

  /** Projects that share a name also show where they are. */
  const twins = useMemo(() => {
    const names = projects.map((project) => project.name.toLowerCase());
    return new Set(names.filter((name, index) => names.indexOf(name) !== index));
  }, [projects]);

  const allGroups = useMemo<PickerGroup[]>(() => (projectOptions.length > 0 ? [{ value: "projects", items: projectOptions }] : []), [projectOptions]);

  const filteredGroups = useMemo<PickerGroup[]>(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length > 0) {
      const matched = projectOptions.filter(({ project }) => {
        const hay = `${project.name} ${project.path} ${tildePath(project.path, home)}`.toLowerCase();
        return terms.every((term) => hay.includes(term));
      });
      return matched.length > 0 ? [{ value: "projects", items: matched }] : [];
    }
    const cutoff = activityDays === 0 ? null : openedAt - activityDays * DAY;
    if (cutoff === null) return allGroups;

    const recent: PickerOption[] = [];
    const older: PickerOption[] = [];
    for (const option of projectOptions) {
      const { project } = option;
      const latest = projectActivityAt(project);
      const active =
        project.pinned ||
        (value !== null && samePath(project.path, value)) ||
        project.threadCount === 0 ||
        (latest !== null && latest >= cutoff);
      (active ? recent : older).push(option);
    }
    const groups: PickerGroup[] = [];
    if (recent.length > 0) groups.push({ value: "recent", items: recent });
    if (older.length > 0) groups.push({ value: "older", separator: recent.length > 0, label: t("sidebar.olderProjects", { n: older.length }), items: older });
    return groups;
  }, [query, projectOptions, allGroups, activityDays, openedAt, value, home, t]);

  const selected = useMemo(() => projectOptions.find(({ project }) => value !== null && samePath(project.path, value)) ?? null, [value, projectOptions]);

  return (
    <Combobox.Root<PickerOption>
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setQuery("");
          setOpenedAt(Date.now());
        }
        setOpen(next);
      }}
      inputValue={query}
      onInputValueChange={setQuery}
      items={allGroups}
      filteredItems={filteredGroups}
      filter={null}
      autoHighlight={query.trim().length > 0}
      value={selected}
      itemToStringLabel={(option) => option.label}
      isItemEqualToValue={(a, b) => samePath(a.project.path, b.project.path)}
      onValueChange={(option) => {
        if (option) onChange(option.project.path);
      }}
    >
      <Combobox.Trigger
        className={cn(composerControlClass, "min-w-0 max-w-full shrink")}
        aria-label={t("composer.project")}
        title={value ? tildePath(value, home) : undefined}
      >
        {value ? (
          current && !current.exists ? (
            <FolderXIcon className="shrink-0" />
          ) : (
            <FolderIcon className="shrink-0" />
          )
        ) : null}
        <span className="min-w-0 truncate sm:max-w-[14rem]">{currentName}</span>
        <ChevronDownIcon className="size-3 shrink-0 opacity-70" />
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner side="top" align="start" sideOffset={6} collisionPadding={8} className="z-[130]">
          <Combobox.Popup className="surface-popover flex max-h-[min(24rem,var(--available-height))] w-[min(17rem,calc(100vw-2rem))] origin-(--transform-origin) flex-col overflow-hidden rounded-xl shadow-[0_16px_40px_-18px_rgb(0_0_0/55%)] outline-none dark:shadow-[0_18px_44px_-18px_rgb(0_0_0/80%)] transition-[scale,opacity] duration-100 data-ending-style:scale-98 data-ending-style:opacity-0 data-starting-style:scale-98 data-starting-style:opacity-0">
            <div className="flex shrink-0 items-center gap-2 border-b border-border/70 px-3">
              <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <Combobox.Input
                aria-label={t("composer.searchProjects")}
                placeholder={t("composer.searchProjects")}
                className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-placeholder"
              />
            </div>
            <Combobox.Empty className="text-center text-xs text-muted-foreground not-empty:px-3 not-empty:py-3">
              {t("composer.noProjects")}
            </Combobox.Empty>
            <Combobox.List className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-1 empty:hidden">
              {(group: PickerGroup) => (
                <Combobox.Group key={group.value} items={group.items}>
                  {group.separator ? <Combobox.Separator className="my-1 h-px bg-border/70" /> : null}
                  {group.label ? (
                    <Combobox.GroupLabel className="px-2 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">
                      {group.label}
                    </Combobox.GroupLabel>
                  ) : null}
                  <Combobox.Collection>
                    {(option: PickerOption) => (
                      <Combobox.Item
                        key={option.key}
                        value={option}
                        title={option.project.path}
                        className="flex w-full min-w-0 cursor-pointer select-none items-center gap-2.5 rounded-lg px-2 py-1 text-left text-sm outline-none data-highlighted:bg-accent data-highlighted:text-accent-foreground"
                      >
                        <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 flex-1 truncate">{option.label}</span>
                        {twins.has(option.label.toLowerCase()) ? (
                          <span className="max-w-[45%] truncate font-mono text-[11px] text-muted-foreground">{tildePath(option.project.path, home)}</span>
                        ) : null}
                        <Combobox.ItemIndicator className="shrink-0">
                          <CheckIcon className="size-3.5" />
                        </Combobox.ItemIndicator>
                      </Combobox.Item>
                    )}
                  </Combobox.Collection>
                </Combobox.Group>
              )}
            </Combobox.List>
            <div className="shrink-0 border-t border-border/70 p-1">
              <FooterRow
                icon={FolderPlusIcon}
                disabled={remoteClient}
                hint={remoteClient ? t("remote.addFolderLocal") : undefined}
                onClick={() => {
                  setOpen(false);
                  onAddFolder();
                }}
              >
                {t("composer.newProject")}
              </FooterRow>
              <FooterRow
                icon={FolderMinusIcon}
                selected={value === null}
                onClick={() => {
                  setOpen(false);
                  onChange(null);
                }}
              >
                {t("new.noProject")}
              </FooterRow>
            </div>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}

function FooterRow({ icon: Icon, selected, disabled, hint, onClick, children }: { icon: LucideIcon; selected?: boolean; disabled?: boolean; hint?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-current={selected || undefined}
      disabled={disabled}
      onClick={onClick}
      className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1 text-left text-sm outline-none hover:bg-accent focus-visible:bg-accent disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{children}</span>
        {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
      </span>
      {selected ? <CheckIcon className="size-3.5 shrink-0" /> : null}
    </button>
  );
}
