import { PlusIcon, XIcon } from "lucide-react";
import { useT } from "~/i18n";
import { useDesktopChrome } from "~/lib/desktopChrome";
import { ariaShortcut, formatShortcut, useBinding } from "~/lib/keyboard";
import { cn } from "~/lib/utils";
import { setSidebarScope, usePrefs } from "~/state/prefs";
import { actions, useRemoteDevice, useStore } from "~/state/store";
import { HostSwitcher, useHasHosts } from "../HostSwitcher";
import { useNow } from "../hooks";
import { SearchButton, TitleNav } from "../TitleBar";
import { Kbd } from "../ui/primitives";
import { VerreMark } from "../VerreMark";
import { useHeaderChromeClass, useWindowDragProps } from "../WindowChrome";
import { SidebarDialogs } from "./SidebarDialogs";
import { SidebarFooter } from "./SidebarFooter";
import { useSidebarRows } from "./useSidebarRows";
import { VirtualRows } from "./VirtualRows";

/** The two controls that lead the list: a surface of their own, on the same edges as the rows below. */
const RAISED = "rounded-lg border-0 bg-card shadow-[0_1px_2px_rgb(0_0_0/5%)] ring-1 ring-border/70 outline-none transition-colors hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-ring";

export function SidebarContent() {
  return (
    <SidebarDialogs>
      <div className="group/sidebar @container flex h-full min-h-0 flex-col select-none">
        <TitleStrip />
        <div className="flex shrink-0 flex-col gap-2 px-2 pt-1 pb-2">
          <div className="flex items-center gap-1.5">
            <NewConversation />
            <SearchButton className={cn(RAISED, "size-8 text-secondary-foreground sm:size-8")} />
          </div>
          <ScopeChip />
        </div>
        <ConversationList />
        <SidebarFooter />
      </div>
    </SidebarDialogs>
  );
}

function TitleStrip() {
  const t = useT();
  const drag = useWindowDragProps();
  const chromeClass = useHeaderChromeClass("sidebar");
  // Beside the macOS traffic lights, the name of the machine takes the mark's room.
  const narrow = useDesktopChrome().chrome === "overlay";
  const hasHosts = useHasHosts();
  const remoteDevice = useRemoteDevice();
  const hostname = useStore((s) => s.app?.hostname);
  return (
    <div {...drag} className={cn("flex h-(--workspace-topbar-height) shrink-0 items-center gap-1.5 ps-4 pe-2", chromeClass)}>
      {narrow && hasHosts ? null : <VerreMark className="size-4" />}
      {hasHosts ? <HostSwitcher /> : <span className="min-w-0 truncate text-sm font-semibold tracking-tight">{(remoteDevice && hostname) || t("app.name")}</span>}
      {/* The phone's drawer closes by itself, so the toggle has nothing to do there. */}
      <div className="ms-auto max-md:[&>div>button:first-child]:hidden">
        <TitleNav />
      </div>
    </div>
  );
}

function NewConversation() {
  const t = useT();
  const shortcut = useBinding("newThread");
  const keys = formatShortcut(shortcut);
  const active = useStore((s) => s.route.view === "new" && !s.route.projectPath);
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      aria-keyshortcuts={ariaShortcut(shortcut)}
      onClick={() => actions.navigate({ view: "new", projectPath: null, agentId: null })}
      className={cn(RAISED, "group/new flex h-8 min-w-0 flex-1 items-center gap-1.5 px-2 text-start text-sm text-foreground")}
    >
      <PlusIcon className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{t("sidebar.newThread")}</span>
      {keys ? <Kbd className="opacity-0 group-hover/new:opacity-100 group-focus-visible/new:opacity-100 pointer-coarse:hidden">{keys}</Kbd> : null}
    </button>
  );
}

function ScopeChip() {
  const t = useT();
  const scoped = usePrefs((s) => s.sidebarScope === "verre");
  if (!scoped) return null;
  return (
    <button
      type="button"
      onClick={() => setSidebarScope("all")}
      className="inline-flex h-6 items-center gap-1 self-start rounded-full bg-sidebar-row-active px-2.5 text-xs text-secondary-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      {t("sidebar.scopeVerreFull")}
      <XIcon className="size-3 text-muted-foreground" />
    </button>
  );
}

function ConversationList() {
  const now = useNow(30_000);
  const { rows, activeId, activeSwarm, showMore, toggleChildren } = useSidebarRows(now);
  return <VirtualRows rows={rows} now={now} activeId={activeId} activeSwarm={activeSwarm} onMore={showMore} onToggleChildren={toggleChildren} />;
}
