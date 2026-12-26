import { SlidersHorizontalIcon } from "lucide-react";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { type SidebarScope, setSidebarScope, THREAD_SOURCES, usePrefs } from "~/state/prefs";
import { actions, useStore } from "~/state/store";
import { Button } from "../ui/button";
import { Menu, MenuCheckboxItem, MenuGroupLabel, MenuItem, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger, Tip } from "../ui/overlay";

function useFiltersOn() {
  const scoped = usePrefs((s) => s.sidebarScope === "verre");
  const filtered = useStore(({ filters }) => filters.sources.length > 0 || filters.showArchived || filters.showHidden || filters.showInternal);
  return scoped || filtered;
}

export function FilterMenu() {
  const t = useT();
  const on = useFiltersOn();
  return (
    <Menu>
      <Tip label={t("sidebar.filter")}>
        <MenuTrigger
          render={<Button size="icon-xs" variant="ghost-muted" aria-label={t("sidebar.filter")} className={cn(on && "text-primary [--control-icon-color:var(--primary)]")} />}
        >
          <SlidersHorizontalIcon />
        </MenuTrigger>
      </Tip>
      <MenuPopup align="end" className="w-56">
        <FilterItems on={on} />
      </MenuPopup>
    </Menu>
  );
}

function FilterItems({ on }: { on: boolean }) {
  const t = useT();
  const filters = useStore((s) => s.filters);
  const scope = usePrefs((s) => s.sidebarScope);
  const hiddenCount = useStore((s) => s.projects.filter((project) => project.hidden).length);
  return (
    <>
      <MenuGroupLabel>{t("sidebar.filterScope")}</MenuGroupLabel>
      <MenuRadioGroup value={scope} onValueChange={(value) => setSidebarScope(value as SidebarScope)}>
        <MenuRadioItem value="all" closeOnClick={false}>
          {t("sidebar.scopeAllFull")}
        </MenuRadioItem>
        <MenuRadioItem value="verre" closeOnClick={false}>
          {t("sidebar.scopeVerreFull")}
        </MenuRadioItem>
      </MenuRadioGroup>
      <MenuSeparator />
      <MenuCheckboxItem checked={filters.showInternal} onCheckedChange={(showInternal) => actions.setFilters({ showInternal })} closeOnClick={false}>
        {t("sidebar.showInternal")}
      </MenuCheckboxItem>
      <MenuCheckboxItem checked={filters.showArchived} onCheckedChange={(showArchived) => actions.setFilters({ showArchived })} closeOnClick={false}>
        {t("sidebar.showArchived")}
      </MenuCheckboxItem>
      <MenuCheckboxItem checked={filters.showHidden} onCheckedChange={(showHidden) => actions.setFilters({ showHidden })} closeOnClick={false}>
        {t("sidebar.showHidden")}
        {hiddenCount > 0 ? <span className="ms-auto text-xs text-muted-foreground tabular-nums">{hiddenCount}</span> : null}
      </MenuCheckboxItem>
      <MenuSeparator />
      <MenuGroupLabel>{t("sidebar.filterSources")}</MenuGroupLabel>
      <div className="grid grid-cols-2">
        {THREAD_SOURCES.map((source) => (
          <MenuCheckboxItem
            key={source}
            checked={filters.sources.includes(source)}
            onCheckedChange={(checked) =>
              actions.setFilters({ sources: checked ? [...filters.sources, source] : filters.sources.filter((other) => other !== source) })
            }
            closeOnClick={false}
          >
            {t(`source.${source}`)}
          </MenuCheckboxItem>
        ))}
      </div>
      {on ? (
        <MenuItem
          onClick={() => {
            setSidebarScope("all");
            actions.setFilters({ sources: [], showArchived: false, showHidden: false, showInternal: false });
          }}
        >
          {t("sidebar.clearFilters")}
        </MenuItem>
      ) : null}
    </>
  );
}
