import { MoonIcon, SettingsIcon, SunIcon } from "lucide-react";
import { useT } from "~/i18n";
import { preferredMode, setTheme, usePrefs } from "~/state/prefs";
import { actions, useStore } from "~/state/store";
import { resolveTheme, themeMode } from "~/styles/themes";
import { QuotaRing } from "../chat/RateLimits";
import { Button } from "../ui/button";
import { Tip } from "../ui/overlay";

export function SidebarFooter() {
  return (
    <footer className="flex shrink-0 items-center gap-1 px-2 pt-1 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
      <SettingsRow />
      <ThemeToggle />
      <QuotaRing />
    </footer>
  );
}

function SettingsRow() {
  const t = useT();
  const lost = useStore((s) => s.connection !== "open");
  return (
    <button
      type="button"
      aria-label={t("sidebar.settings")}
      aria-haspopup="dialog"
      onClick={() => actions.navigate({ view: "settings", section: "general" })}
      className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2 text-start text-sm text-secondary-foreground outline-none hover:bg-sidebar-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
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
