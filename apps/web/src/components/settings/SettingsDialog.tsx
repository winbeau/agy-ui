import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { ChevronLeftIcon, ChevronRightIcon, SearchIcon, XIcon } from "lucide-react";
import { type ComponentType, type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useT } from "~/i18n";
import { useDesktopChrome } from "~/lib/desktopChrome";
import { matchesCommand } from "~/lib/keyboard";
import { cn } from "~/lib/utils";
import { useHostName } from "~/state/hosts";
import { type SettingsSection, actions, useRemoteDevice, useStore } from "~/state/store";
import { Button } from "../ui/button";
import { useHeaderChromeClass } from "../WindowChrome";
import { AboutSection } from "./AboutSection";
import { AgentSection } from "./AgentSection";
import { AppearanceSection } from "./AppearanceSection";
import { SettingsAside } from "./aside";
import { SECTION_GROUPS, SECTION_ICONS, SECTION_OWNER } from "./catalog";
import { GeneralSection } from "./GeneralSection";
import { KeyboardSection } from "./KeyboardSection";
import { Notice } from "./kit";
import { NotificationsSection } from "./NotificationsSection";
import { RemoteSection } from "./RemoteSection";
import { type SearchEntry, searchEntries, searchSettings } from "./search";
import { StorageSection } from "./StorageSection";
import { ThreadsSection } from "./ThreadsSection";
import { VoiceSection } from "./VoiceSection";

const PAGES: Record<SettingsSection, ComponentType> = {
  general: GeneralSection,
  appearance: AppearanceSection,
  voice: VoiceSection,
  keyboard: KeyboardSection,
  notifications: NotificationsSection,
  agents: AgentSection,
  threads: ThreadsSection,
  remote: RemoteSection,
  storage: StorageSection,
  about: AboutSection,
};

const OVERLAYS = ["dialog", "alertdialog", "menu", "listbox"].map((role) => `[role="${role}"]:not([data-closed])`).join(", ");

/** Whether the settings are open with nothing over them, be it a menu of their own or the command palette. */
export function settingsOnTop() {
  return [...document.querySelectorAll(OVERLAYS)].at(-1)?.hasAttribute("data-settings") ?? false;
}

/** The settings, over whatever page they were opened from. */
export function SettingsDialog() {
  const t = useT();
  const section = useStore((s) => s.settingsSection);
  // What the dialog still shows while it fades out.
  const last = useRef<SettingsSection>("general");
  if (section) last.current = section;
  const [aside, setAside] = useState(false);
  const popupRef = useRef<HTMLDivElement>(null);
  const currentRef = useRef<HTMLButtonElement>(null);

  // A key or a press belongs to what lies on top. This dialog hears of it too, and by then a menu
  // or the command palette has closed, so whether one was there is read before any of them reacts.
  const covered = useRef(false);
  useEffect(() => {
    if (!section) return;
    const look = () => {
      covered.current = !settingsOnTop();
    };
    window.addEventListener("keydown", look, true);
    window.addEventListener("pointerdown", look, true);
    return () => {
      window.removeEventListener("keydown", look, true);
      window.removeEventListener("pointerdown", look, true);
    };
  }, [section]);

  // What opened the settings may be gone with the command palette or the sidebar of a narrow window.
  const opener = useRef<Element | null>(null);
  const open = section !== null;
  useLayoutEffect(() => {
    if (open) opener.current = document.activeElement;
  }, [open]);
  const finalFocus = () => {
    const { activeElement } = document;
    if (opener.current?.isConnected || (activeElement !== document.body && !popupRef.current?.contains(activeElement))) return true;
    return matchMedia("(pointer: coarse)").matches ? false : document.querySelector<HTMLElement>("textarea[data-composer]");
  };

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next, details) => {
        if (next) return;
        if ((details.reason === "escape-key" || details.reason === "outside-press") && covered.current) {
          details.cancel();
          return;
        }
        // Text fields save when they lose the focus.
        if (document.activeElement instanceof HTMLElement && popupRef.current?.contains(document.activeElement)) document.activeElement.blur();
        actions.closeSettings();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop
          className={cn(
            "fixed inset-0 z-50 bg-black/30 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 dark:bg-black/50",
            aside && "opacity-0",
          )}
        />
        <DialogPrimitive.Popup
          ref={popupRef}
          data-settings
          // Dialogs keep the arrow keys to themselves, so the shell never hears of these two.
          onKeyDown={(event) => {
            const back = matchesCommand(event.nativeEvent, "navBack");
            if (!back && !matchesCommand(event.nativeEvent, "navForward")) return;
            if (event.target instanceof Element && event.target.matches("input, textarea")) return;
            if (!settingsOnTop()) return;
            event.preventDefault();
            if (back) actions.goBack();
            else actions.goForward();
          }}
          finalFocus={finalFocus}
          initialFocus={() => (currentRef.current?.checkVisibility() ? currentRef.current : popupRef.current)}
          className={cn(
            "fixed inset-0 z-50 m-auto flex overflow-hidden bg-background text-foreground outline-none transition-[scale,opacity] duration-200 ease-(--ease-expo) data-ending-style:opacity-0 data-starting-style:opacity-0",
            "max-md:flex-col max-md:pt-[env(safe-area-inset-top)]",
            "md:h-[max(80dvh,min(40rem,100dvh-3rem))] md:w-[min(64rem,100vw-4rem)] md:rounded-3xl md:shadow-[0_0_0_0.5px_var(--sheet-edge),0_24px_64px_-12px_rgb(0_0_0/35%)] md:data-ending-style:scale-98 md:data-starting-style:scale-98",
            aside && "pointer-events-none opacity-0",
          )}
        >
          <DialogPrimitive.Title className="sr-only">{t("settings.title")}</DialogPrimitive.Title>
          <SettingsAside value={setAside}>
            <Contents section={section ?? last.current} currentRef={currentRef} />
          </SettingsAside>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function Contents({ section, currentRef }: { section: SettingsSection; currentRef: React.RefObject<HTMLButtonElement | null> }) {
  const t = useT();
  const { embeddedCore, chrome } = useDesktopChrome();
  const chromeClass = useHeaderChromeClass("main-full");
  const paired = useRemoteDevice();
  const [query, setQuery] = useState("");
  // A narrow window shows the list or a section. Opened without a wish for one, which leads to the first, it starts with the list.
  const [list, setList] = useState(section === "general");
  const [target, setTarget] = useState<SearchEntry | null>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const entries = useMemo(() => searchEntries(t, { desktop: embeddedCore, paired }), [t, embeddedCore, paired]);
  const found = useMemo(() => searchSettings(entries, query), [entries, query]);
  const searching = query.trim() !== "";

  // Another part of the app may ask for a section while the dialog is open.
  const shown = useRef(section);
  useEffect(() => {
    if (shown.current === section) return;
    shown.current = section;
    setList(false);
  }, [section]);
  useJump(paneRef, section, target);

  const show = (next: SettingsSection, entry: SearchEntry | null = null) => {
    setTarget(entry && { ...entry });
    setList(false);
    actions.navigate({ view: "settings", section: next });
    if (next === section && !entry?.setting) paneRef.current?.scrollTo({ top: 0 });
    // The list is about to disappear from a narrow window, and the focus with it.
    if (!matchMedia("(min-width: 48rem)").matches) requestAnimationFrame(() => paneRef.current?.focus({ preventScroll: true }));
  };
  const back = () => {
    setList(true);
    requestAnimationFrame(() => (searching ? searchRef : currentRef).current?.focus());
  };

  const moveFocus = (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
    const stops = [...event.currentTarget.querySelectorAll<HTMLElement>("input, button[data-stop]")];
    const next = stops[stops.indexOf(document.activeElement as HTMLElement) + (event.key === "ArrowDown" ? 1 : -1)];
    event.preventDefault();
    next?.focus();
  };

  const Page = PAGES[section];
  return (
    <>
      <div className={cn("flex h-12 shrink-0 items-center gap-1 border-b border-border px-2 md:hidden", chrome !== "web" && chromeClass)}>
        {list ? (
          <span className="px-2 text-base font-medium">{t("settings.title")}</span>
        ) : (
          <Button variant="ghost" className="gap-1 px-1.5" onClick={back}>
            <ChevronLeftIcon />
            {t("settings.title")}
          </Button>
        )}
        <DialogPrimitive.Close className="ms-auto" render={<Button size="icon" variant="ghost-muted" aria-label={t("common.close")} />}>
          <XIcon />
        </DialogPrimitive.Close>
      </div>
      <nav
        aria-label={t("settings.title")}
        onKeyDown={moveFocus}
        className={cn("flex min-h-0 flex-col bg-sidebar p-2 max-md:flex-1 md:w-56 md:shrink-0", !list && "max-md:hidden")}
      >
        <div className="relative m-1 mb-0 shrink-0 max-md:m-0">
          <SearchIcon aria-hidden className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={searchRef}
            type="text"
            value={query}
            aria-label={t("settings.search")}
            placeholder={t("settings.search")}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter" && found[0]) {
                event.preventDefault();
                show(found[0].section, found[0]);
              } else if (event.key === "Escape" && query) {
                event.stopPropagation();
                setQuery("");
              }
            }}
            className={cn(
              "h-8 w-full rounded-full border border-border bg-secondary ps-8 text-sm text-ellipsis outline-none placeholder:text-placeholder focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/24 max-md:h-10 max-md:text-base",
              query ? "pe-8" : "pe-3",
            )}
          />
          {query ? (
            <Button
              size="icon-xs"
              variant="ghost-muted"
              className="absolute end-1 top-1/2 -translate-y-1/2 rounded-full"
              aria-label={t("settings.searchClear")}
              onClick={() => {
                setQuery("");
                searchRef.current?.focus();
              }}
            >
              <XIcon />
            </Button>
          ) : null}
        </div>
        <div className="-mx-2 min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-3 max-md:px-2">
          {searching ? (
            <>
              <p role="status" className={cn("px-2 py-1 text-xs text-muted-foreground", found.length > 0 && "sr-only")}>
                {found.length ? t("settings.searchFound", { n: found.length }) : t("settings.searchEmpty")}
              </p>
              {found.map((entry) => {
                const Icon = SECTION_ICONS[entry.section];
                return (
                  <NavItem key={entry.setting ?? entry.section} icon={<Icon />} current={target?.setting === entry.setting && target.section === entry.section} onClick={() => show(entry.section, entry)}>
                    <span className="block truncate">{entry.label}</span>
                    {entry.setting ? <span className="block truncate text-xs text-muted-foreground">{t(`settings.${entry.section}`)}</span> : null}
                  </NavItem>
                );
              })}
            </>
          ) : (
            SECTION_GROUPS.map((group) => (
              <div key={group.label} role="group" aria-label={t(group.label)} className="flex flex-col gap-0.5 not-first:mt-5">
                <div aria-hidden className="px-2 pb-1 text-xs font-medium text-muted-foreground uppercase">
                  {t(group.label)}
                </div>
                {group.sections.map((id) => {
                  const Icon = SECTION_ICONS[id];
                  return (
                    <NavItem key={id} ref={id === section ? currentRef : undefined} icon={<Icon />} current={id === section} onClick={() => show(id)}>
                      <span className="block truncate">{t(`settings.${id}`)}</span>
                    </NavItem>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </nav>
      <div key={section} ref={paneRef} tabIndex={-1} className={cn("scrollbar-inset min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain outline-none", list && "max-md:hidden")}>
        <div className="mx-auto w-full max-w-2xl px-4 pt-6 pb-10 max-md:pt-4 md:ps-6 md:pe-13 lg:pe-6">
          <h3 className="text-xl font-normal">{t(`settings.${section}`)}</h3>
          <p className="mt-1 text-pretty text-sm text-muted-foreground">{t(`settings.${section}Description`)}</p>
          <OwnerNotice section={section} />
          <Page />
        </div>
      </div>
      <DialogPrimitive.Close className="absolute end-4 top-4 max-md:hidden" render={<Button size="icon-sm" variant="ghost-muted" aria-label={t("common.close")} />}>
        <XIcon />
      </DialogPrimitive.Close>
    </>
  );
}

function OwnerNotice({ section }: { section: SettingsSection }) {
  const t = useT();
  const host = useHostName();
  const owner = SECTION_OWNER[section];
  if (!host || !owner) return null;
  return <Notice tone="info">{t(owner === "host" ? "host.settingsHost" : "host.settingsDevice", { host })}</Notice>;
}

function NavItem({ ref, icon, current, onClick, children }: { ref?: React.Ref<HTMLButtonElement>; icon: ReactNode; current: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      ref={ref}
      type="button"
      data-stop
      aria-current={current ? "page" : undefined}
      onClick={onClick}
      className={cn(
        "flex min-h-7 w-full items-center gap-1.5 rounded-lg px-2 py-1 text-start text-sm text-secondary-foreground outline-none hover:bg-sidebar-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring max-md:min-h-11 max-md:gap-2.5 max-md:text-base [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground",
        current && "md:bg-sidebar-row-active md:text-foreground md:[&>svg]:text-foreground",
      )}
    >
      {icon}
      <span className="min-w-0 flex-1">{children}</span>
      <ChevronRightIcon className="md:hidden" />
    </button>
  );
}

/** Scrolls to the row a search result names and marks it for a moment. Some pages load their rows
 * late, and some rows wait in a closed part, so it keeps looking until the row is there. */
function useJump(paneRef: React.RefObject<HTMLDivElement | null>, section: SettingsSection, target: SearchEntry | null) {
  useEffect(() => {
    const pane = paneRef.current;
    if (!pane || !target?.setting || target.section !== section) return;
    const find = (id: string | null | undefined) => (id ? pane.querySelector<HTMLElement>(`[data-setting="${id}"]`) : null);
    const show = () => {
      const row = find(target.setting) ?? find(target.under);
      if (!row) return false;
      if (row.dataset.setting !== target.setting && row.getAttribute("aria-expanded") === "false" && !row.hasAttribute("disabled")) {
        row.click();
        return false;
      }
      row.scrollIntoView({ block: "center" });
      row.focus({ preventScroll: true });
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      row.animate({ backgroundColor: ["color-mix(in srgb, var(--primary) 16%, transparent)", "transparent"] }, { duration: 1600, easing: still ? "step-end" : "ease-out" });
      return true;
    };
    if (show()) return;
    const observer = new MutationObserver(() => show() && observer.disconnect());
    observer.observe(pane, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [paneRef, section, target]);
}
