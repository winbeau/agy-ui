import {
  BotIcon,
  FileDiffIcon,
  FileIcon,
  FilesIcon,
  FileTextIcon,
  MaximizeIcon,
  MessageCirclePlusIcon,
  MinimizeIcon,
  PanelRightIcon,
  PlusIcon,
  ShapesIcon,
  SquareDashedIcon,
  SquareTerminalIcon,
  XIcon,
} from "lucide-react";
import { type ComponentType, useEffect, useRef } from "react";
import { type MessageKey, useT } from "~/i18n";
import { docTitle } from "~/lib/docTitle";
import { basename } from "~/lib/format";
import { formatShortcut, useBinding } from "~/lib/keyboard";
import { messageParts } from "~/lib/quote";
import { cn } from "~/lib/utils";
import { actions, drawerKey, type PanelTabs, type RightDrawer, useStore } from "~/state/store";
import { Button } from "../ui/button";
import { Tip } from "../ui/overlay";
import { Bee } from "./swarm/parts";
import { useTerminal } from "./terminal/sessions";
import { useHeaderChromeClass, useWindowDragProps } from "../WindowChrome";
import { TitleNav } from "../TitleBar";
import { usePrefs } from "~/state/prefs";

export type PanelIcon = ComponentType<{ className?: string }>;

function SwarmBee() {
  return <Bee name="swarm" scale={1} />;
}

/** Icon and name of every kind of tab, in the order the new tab page lists them. */
export const PANEL_KINDS: Record<RightDrawer["kind"], { icon: PanelIcon; label: MessageKey }> = {
  swarm: { icon: SwarmBee, label: "swarm.title" },
  side: { icon: MessageCirclePlusIcon, label: "side.title" },
  changes: { icon: FileDiffIcon, label: "panel.review" },
  artifacts: { icon: ShapesIcon, label: "panel.artifacts" },
  artifact: { icon: FileTextIcon, label: "panel.artifacts" },
  files: { icon: FilesIcon, label: "panel.files" },
  file: { icon: FileIcon, label: "panel.openFile" },
  terminal: { icon: SquareTerminalIcon, label: "panel.terminal" },
  children: { icon: BotIcon, label: "panel.subagents" },
  child: { icon: BotIcon, label: "drawer.child" },
  home: { icon: SquareDashedIcon, label: "panel.newTab" },
};

const NO_TABS: PanelTabs = { tabs: [], active: null, open: false };

function Tab({ threadId, tab, active }: { threadId: string; tab: RightDrawer; active: boolean }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const { icon: Icon, label } = PANEL_KINDS[tab.kind];
  const childTitle = useStore((s) => (tab.kind === "child" ? (s.threads[tab.threadId] ?? s.open[tab.threadId]?.summary)?.title : undefined));
  const question = useStore((s) => {
    if (tab.kind !== "side" || !tab.id) return undefined;
    const answered = s.open[threadId]?.sideAnswers.find((answer) => s.sideChats[answer.id] === tab.id);
    return (answered ?? s.sideQuestions[threadId]?.find((entry) => entry.chat === tab.id))?.question;
  });
  const shell = useTerminal(tab.kind === "terminal" ? tab.id : "").shell || undefined;
  const asked = question && messageParts(question).findLast((part) => part.kind === "text")?.text;
  const name = childTitle ?? shell ?? asked ?? (tab.kind === "side" ? t("side.new") : tab.kind === "artifact" ? docTitle(tab.path) : tab.kind === "file" ? basename(tab.path) : t(label));
  const key = drawerKey(tab);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  return (
    <div
      ref={ref}
      role="tab"
      tabIndex={active ? 0 : -1}
      aria-selected={active}
      title={name}
      onClick={() => actions.openPanel(tab)}
      onAuxClick={(event) => {
        if (event.button === 1) actions.closePanelTab(key);
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
          event.preventDefault();
          actions.stepPanelTab(event.key === "ArrowRight" ? 1 : -1);
        } else if (event.key === "Delete" || event.key === "Backspace") actions.closePanelTab(key);
        else if (event.key === "Enter" || event.key === " ") actions.openPanel(tab);
      }}
      className={cn(
        "group/tab relative flex h-7 max-w-52 shrink-0 cursor-pointer select-none items-center gap-1.5 rounded-full px-3 text-sm pointer-coarse:pe-7 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        active ? "bg-secondary text-foreground" : "text-secondary-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 truncate group-focus-within/tab:[mask-image:linear-gradient(to_left,transparent_14px,black_28px)] group-hover/tab:[mask-image:linear-gradient(to_left,transparent_14px,black_28px)]">{name}</span>
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("panel.closeTab")}
        onClick={(event) => {
          event.stopPropagation();
          actions.closePanelTab(key);
        }}
        className="absolute end-1.5 flex size-5 items-center justify-center rounded-full text-muted-foreground opacity-0 hover:bg-secondary hover:text-foreground group-focus-within/tab:opacity-100 group-hover/tab:opacity-100 pointer-coarse:opacity-100"
      >
        <XIcon className="size-3.5" />
      </button>
    </div>
  );
}

/** The side panel's part of the title bar: its open tabs, a button for another one, and the
 * controls that maximize or close the panel. */
export function PanelTabStrip({ threadId }: { threadId: string }) {
  const t = useT();
  const drag = useWindowDragProps();
  const chromeClass = useHeaderChromeClass("drawer");
  const shown = useStore((s) => s.rightDrawer);
  const panel = useStore((s) => s.panels[threadId]) ?? NO_TABS;
  const tabs = panel.tabs.length > 0 || !shown ? panel.tabs : [shown];
  const activeKey = shown && drawerKey(shown);
  const maximized = useStore((s) => s.panelMaximized);
  const collapsed = usePrefs((s) => s.sidebarCollapsed);
  const shortcut = formatShortcut(useBinding("panel"));
  return (
    <div {...drag} className={cn("flex h-(--workspace-topbar-height) shrink-0 items-center gap-1 ps-2 pe-2", chromeClass)}>
      {maximized && collapsed ? <TitleNav /> : null}
      <div role="tablist" aria-label={t("panel.tabs")} className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
        {tabs.map((tab) => (
          <Tab key={drawerKey(tab)} threadId={threadId} tab={tab} active={drawerKey(tab) === activeKey} />
        ))}
      </div>
      <Tip label={t("panel.newTab")} side="bottom">
        <Button size="icon-sm" variant="ghost-muted" aria-label={t("panel.newTab")} onClick={() => actions.openPanel({ kind: "home" })}>
          <PlusIcon />
        </Button>
      </Tip>
      <div className="ms-auto flex shrink-0 items-center gap-0.5 ps-1">
        <Tip label={maximized ? t("panel.restore") : t("panel.maximize")} side="bottom">
          <Button size="icon-sm" variant="ghost-muted" className="max-md:hidden" aria-label={maximized ? t("panel.restore") : t("panel.maximize")} onClick={actions.togglePanelMaximized}>
            {maximized ? <MinimizeIcon /> : <MaximizeIcon />}
          </Button>
        </Tip>
        <Tip label={shortcut ? `${t("panel.toggle")} · ${shortcut}` : t("panel.toggle")} side="bottom">
          <Button size="icon-sm" variant="ghost-muted" aria-label={t("panel.toggle")} aria-pressed onClick={actions.togglePanel}>
            <PanelRightIcon />
          </Button>
        </Tip>
      </div>
    </div>
  );
}
