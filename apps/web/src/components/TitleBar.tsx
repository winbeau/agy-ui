import { ArrowLeftIcon, ArrowRightIcon, PanelLeftIcon, SearchIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "~/i18n";
import { type CommandId, formatShortcut, useBinding } from "~/lib/keyboard";
import { cn } from "~/lib/utils";
import { usePrefs } from "~/state/prefs";
import { actions, useStore } from "~/state/store";
import { HostTag } from "./HostSwitcher";
import { Button } from "./ui/button";
import { Tip } from "./ui/overlay";
import { useHeaderChromeClass, useWindowDragProps } from "./WindowChrome";

function NavButton({ label, command, disabled, onClick, children }: { label: string; command: CommandId; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  const shortcut = formatShortcut(useBinding(command));
  return (
    <Tip label={shortcut ? `${label} · ${shortcut}` : label} side="bottom">
      <Button size="icon-sm" variant="ghost-muted" aria-label={label} disabled={disabled} onClick={onClick}>
        {children}
      </Button>
    </Tip>
  );
}

/** Sidebar toggle, history and search. They sit above the sidebar, or lead the page's title bar
 * once the sidebar is collapsed, so they never move away. */
export function TitleNav() {
  const t = useT();
  const collapsed = usePrefs((s) => s.sidebarCollapsed);
  // Back and Forward follow browser history, which moves with the route.
  useStore((s) => s.route);
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <NavButton label={collapsed ? t("sidebar.expand") : t("sidebar.collapse")} command="sidebar" onClick={actions.toggleSidebar}>
        <PanelLeftIcon />
      </NavButton>
      <NavButton label={t("sidebar.back")} command="navBack" disabled={!actions.canGoBack()} onClick={() => actions.goBack()}>
        <ArrowLeftIcon />
      </NavButton>
      <NavButton label={t("sidebar.forward")} command="navForward" disabled={!actions.canGoForward()} onClick={() => actions.goForward()}>
        <ArrowRightIcon />
      </NavButton>
      <NavButton label={t("sidebar.search")} command="palette" onClick={() => useStore.setState({ paletteOpen: true })}>
        <SearchIcon />
      </NavButton>
    </div>
  );
}

/** The strip above the sheet. Empty parts of it move the window. */
export function TitleBar({ slot = "main-full", drag: draggable = true, className, children }: { slot?: "main" | "main-full"; drag?: boolean; className?: string; children?: ReactNode }) {
  const t = useT();
  const drag = useWindowDragProps();
  const chromeClass = useHeaderChromeClass(slot);
  const collapsed = usePrefs((s) => s.sidebarCollapsed);
  return (
    <header {...(draggable ? drag : undefined)} className={cn("@container/title flex h-(--workspace-topbar-height) shrink-0 items-center gap-2 ps-4 pe-2", chromeClass, className)}>
      <Button
        size="icon-sm"
        variant="ghost-muted"
        className="-ms-1.5 md:hidden"
        aria-label={t("sidebar.toggle")}
        onClick={() => useStore.setState({ mobileSidebarOpen: true })}
      >
        <PanelLeftIcon />
      </Button>
      {collapsed ? (
        <div className="-ms-1.5 max-md:hidden">
          <TitleNav />
        </div>
      ) : null}
      <HostTag className={collapsed ? undefined : "md:hidden"} />
      {children}
    </header>
  );
}
