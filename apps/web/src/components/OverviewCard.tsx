import { FileDiffIcon, FileIcon, type LucideIcon, MessageCirclePlusIcon, MoreVerticalIcon, SquareTerminalIcon, WaypointsIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { setSidebarGroupOpen, usePrefs } from "~/state/prefs";
import { actions, useIsLocalDesktop, useStore } from "~/state/store";
import { parentLookup, swarmOfThread, useSwarms } from "~/state/swarm";
import { useBackgroundTasks } from "./drawer/home/hooks";
import { HomeRow } from "./drawer/home/rows";
import { ArtifactsSection, cardRow, OVERVIEW_SECTIONS, type OverviewSection, type SectionProps, SideChatsSection, SubagentsSection, TasksSection } from "./overview/sections";
import { Button } from "./ui/button";
import { Menu, MenuCheckboxItem, MenuPopup, MenuTrigger } from "./ui/overlay";

const SECTIONS: [OverviewSection, (props: SectionProps) => ReactNode][] = [
  ["side", SideChatsSection],
  ["subagents", SubagentsSection],
  ["tasks", TasksSection],
  ["artifacts", ArtifactsSection],
];
const prefKey = (section: OverviewSection) => `overview:${section}`;

/** What a conversation has produced and the ways to look at it. It is as high as its content and
 * scrolls inside itself once that outgrows its container. */
export function OverviewCard({ threadId }: { threadId: string }) {
  const t = useT();
  const cwd = useStore((s) => (s.threads[threadId] ?? s.open[threadId]?.summary)?.cwd?.trim() || null);
  const local = useIsLocalDesktop();
  const shown = usePrefs((s) => s.sidebarGroupsOpen);
  const background = useBackgroundTasks(threadId);
  return (
    <aside
      aria-label={t("overview.title")}
      className="scrollbar-inset max-h-full w-[310px] max-w-full overflow-y-auto overscroll-contain rounded-xl border border-card-border bg-card shadow-raised select-none"
    >
      <div className="pt-[3px] pb-1">
        <div className="flex h-6 items-center justify-between ps-3 pe-2 text-xs text-muted-foreground">
          <h2 className="truncate">{t("overview.title")}</h2>
          <SectionMenu />
        </div>
        <div className="px-1">
          <PanelRow icon={FileDiffIcon} label={t("panel.review")} onClick={() => actions.openPanel({ kind: "changes" })} />
          <PanelRow icon={FileIcon} label={t("panel.files")} onClick={() => actions.openPanel({ kind: "files", view: "tree" })} />
          {local && cwd ? <PanelRow icon={SquareTerminalIcon} label={t("panel.terminal")} onClick={() => actions.openTerminal(cwd)} /> : null}
          <PanelRow icon={MessageCirclePlusIcon} label={t("side.title")} onClick={() => actions.openPanel({ kind: "side" })} />
          <SwarmPanelRow threadId={threadId} />
        </div>
      </div>
      {SECTIONS.map(([section, Section]) => (shown[prefKey(section)] === false ? null : <Section key={`${section}:${threadId}`} threadId={threadId} background={background} />))}
    </aside>
  );
}

function PanelRow(props: { icon: LucideIcon; label: string; onClick: () => void }) {
  return <HomeRow {...props} className={cn(cardRow, "[&>svg]:text-secondary-foreground")} />;
}

function SwarmPanelRow({ threadId }: { threadId: string }) {
  const t = useT();
  const threads = useStore((s) => s.threads);
  const member = useSwarms((s) => swarmOfThread(threadId, parentLookup(threads), s) !== null);
  return member ? <PanelRow icon={WaypointsIcon} label={t("swarm.title")} onClick={() => actions.openPanel({ kind: "swarm" })} /> : null;
}

function SectionMenu() {
  const t = useT();
  const shown = usePrefs((s) => s.sidebarGroupsOpen);
  return (
    <Menu>
      <MenuTrigger render={<Button size="icon-xs" variant="ghost-muted" aria-label={t("thread.more")} />}>
        <MoreVerticalIcon />
      </MenuTrigger>
      <MenuPopup align="end">
        {SECTIONS.map(([section]) => (
          <MenuCheckboxItem
            key={section}
            checked={shown[prefKey(section)] !== false}
            onCheckedChange={(checked) => setSidebarGroupOpen(prefKey(section), checked)}
            closeOnClick={false}
          >
            {t(OVERVIEW_SECTIONS[section])}
          </MenuCheckboxItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}
