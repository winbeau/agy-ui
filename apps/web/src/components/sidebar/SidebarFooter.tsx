import { MoonIcon, SettingsIcon, SunIcon } from "lucide-react";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { preferredMode, setTheme, usePrefs } from "~/state/prefs";
import { actions, useStore } from "~/state/store";
import { resolveTheme, themeMode } from "~/styles/themes";
import { QuotaSummary } from "../chat/RateLimits";
import { Button } from "../ui/button";
import { Tip } from "../ui/overlay";

export function SidebarFooter() {
  return (
    <footer className="flex shrink-0 flex-col gap-1 px-2 pt-1 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
      <QuotaSummary />
      <div className="flex items-center gap-1">
        <SettingsRow />
        <ThemeToggle />
      </div>
    </footer>
  );
}

function SettingsRow() {
  const t = useT();
  const active = useStore((s) => s.route.view === "settings");
  const lost = useStore((s) => s.connection !== "open");
  return (
    <button
      type="button"
      aria-label={t("sidebar.settings")}
      aria-current={active ? "page" : undefined}
      onClick={() => actions.navigate({ view: "settings", section: "general" })}
      className={cn(
        "flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        active ? "bg-sidebar-row-active text-foreground" : "text-secondary-foreground hover:bg-sidebar-row-hover hover:text-foreground",
      )}
    >
      <SettingsIcon className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{t("sidebar.settings")}</span>
      {lost ? <span role="img" aria-label={t("conn.lost")} title={t("conn.lost")} className="size-[7px] shrink-0 rounded-full bg-warning motion-safe:animate-pulse" /> : null}
    </button>
  );
}

function ThemeToggle() {
  const t = useT();
  // A custom theme made for one appearance looks the same in both modes, so there is nothing to switch.
  const mode = usePrefs((s) => {
    const theme = resolveTheme(s.themeId, s.customThemes);
    return themeMode(theme, "light") === themeMode(theme, "dark") ? null : preferredMode(s.theme, s.systemDark);
  });
  if (!mode) return null;
  const label = mode === "dark" ? t("sidebar.themeLight") : t("sidebar.themeDark");
  return (
    <Tip label={label}>
      <Button size="icon-sm" variant="ghost-muted" aria-label={label} onClick={() => setTheme(mode === "dark" ? "light" : "dark")}>
        {mode === "dark" ? <SunIcon /> : <MoonIcon />}
      </Button>
    </Tip>
  );
}
