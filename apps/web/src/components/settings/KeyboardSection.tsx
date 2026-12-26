import { RotateCcwIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useT } from "~/i18n";
import { useDesktopChrome } from "~/lib/desktopChrome";
import {
  COMMANDS,
  type CommandId,
  bindingProblem,
  defaultBinding,
  formatShortcut,
  isBareShortcut,
  shortcutFromEvent,
  useBinding,
} from "~/lib/keyboard";
import { cn, isMac } from "~/lib/utils";
import { resetKeybindings, setKeybinding, usePrefs } from "~/state/prefs";
import { Button } from "../ui/button";
import { Tip } from "../ui/overlay";
import { Kbd } from "../ui/primitives";
import { shortcutSetting } from "./catalog";
import { Group, Row } from "./kit";

export function KeyboardSection() {
  const t = useT();
  const changed = usePrefs((s) => Object.keys(s.keybindings).length > 0);
  const desktop = useDesktopChrome().chrome !== "web";
  return (
    <>
      <Group
        title={t("settings.shortcuts")}
        note={t("settings.shortcutsHint")}
        action={
          changed ? (
            <Button size="sm" variant="outline" onClick={resetKeybindings}>
              <RotateCcwIcon />
              {t("settings.shortcutsResetAll")}
            </Button>
          ) : undefined
        }
      >
        {COMMANDS.map((command) => (
          <ShortcutRow key={command.id} id={command.id} label={t(command.label)} />
        ))}
      </Group>
      <Group title={t("settings.shortcutsFixed")}>
        <Row label={t("keys.answer")}>
          <Kbd>1–9</Kbd>
        </Row>
        <Row label={t("keys.jumpActive")}>
          <Kbd>{isMac ? "⌥1–9" : "Alt+1–9"}</Kbd>
        </Row>
        {desktop ? (
          <Row label={t("keys.zoom")}>
            <Kbd>{isMac ? "⌘=  ⌘−  ⌘0" : "Ctrl+=  Ctrl+−  Ctrl+0"}</Kbd>
          </Row>
        ) : null}
      </Group>
    </>
  );
}

function ShortcutRow({ id, label }: { id: CommandId; label: string }) {
  const t = useT();
  const current = useBinding(id);
  const [recording, setRecording] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const apply = useCallback(
    (shortcut: string) => {
      const found = bindingProblem(id, shortcut);
      if (found) {
        setProblem(
          found.kind === "modifier"
            ? t("settings.shortcutNeedsModifier", { mod: isMac ? "⌘" : "Ctrl" })
            : t("settings.shortcutConflict", { command: t(found.by) }),
        );
        return false;
      }
      setKeybinding(id, shortcut === defaultBinding(id) ? null : shortcut);
      setProblem(null);
      return true;
    },
    [id, t],
  );
  useEffect(() => {
    if (!recording) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
      if (plain && event.key === "Escape" && id !== "stop") {
        setRecording(false);
        return;
      }
      if (plain && (event.key === "Backspace" || event.key === "Delete")) {
        setKeybinding(id, "");
        setRecording(false);
        setProblem(null);
        return;
      }
      const shortcut = shortcutFromEvent(event);
      if (!shortcut) return;
      if (apply(shortcut)) setRecording(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, id, apply]);
  const isDefault = current === defaultBinding(id);
  const hint = problem ?? (id === "stop" && isBareShortcut(current) ? t("keys.stopHint") : undefined);
  return (
    <Row id={shortcutSetting(id)} label={label} hint={problem ? <span className="text-destructive-foreground">{hint}</span> : hint}>
      {!isDefault ? (
        <Tip label={t("settings.shortcutReset")}>
          <Button size="icon-sm" variant="ghost-muted" aria-label={t("settings.shortcutReset")} onClick={() => apply(defaultBinding(id))}>
            <RotateCcwIcon />
          </Button>
        </Tip>
      ) : null}
      <Button
        variant="outline"
        aria-pressed={recording}
        aria-label={`${label}: ${current ? formatShortcut(current) : t("settings.shortcutOff")}`}
        className={cn("min-w-28 justify-center tabular-nums", recording && "border-primary text-primary", !current && "text-muted-foreground")}
        onClick={() => {
          setProblem(null);
          setRecording((value) => !value);
        }}
        onBlur={() => setRecording(false)}
      >
        {recording ? t("settings.shortcutRecord") : current ? formatShortcut(current) : t("settings.shortcutOff")}
      </Button>
    </Row>
  );
}
