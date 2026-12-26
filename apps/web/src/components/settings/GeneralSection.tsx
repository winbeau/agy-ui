import { useEffect, useState } from "react";
import { htmlLangTag, LOCALE_LABELS, LOCALES, useT } from "~/i18n";
import { getLaunchAtLogin, setLaunchAtLogin, useDesktopChrome } from "~/lib/desktopChrome";
import { SEND_KEYS } from "~/lib/keyboard";
import { isMac } from "~/lib/utils";
import { type LanguagePref, setLanguage, setSendKey, usePrefs } from "~/state/prefs";
import { useCanManageHost, useRemoteDevice } from "~/state/store";
import { errorMessage, toast } from "~/state/toast";
import { Group, SelectRow, SwitchRow } from "./kit";
import { useSettings } from "./useSettings";

const EDITORS = ["auto", "cursor", "code", "zed", "system"] as const;

export function GeneralSection() {
  const t = useT();
  const language = usePrefs((s) => s.language);
  const sendKey = usePrefs((s) => s.sendKey);
  const { settings, update } = useSettings();
  const remoteClient = useRemoteDevice();
  const { embeddedCore } = useDesktopChrome();
  const canManage = useCanManageHost();
  const [saving, setSaving] = useState(false);
  return (
    <>
      <Group title={t("settings.group.interface")}>
        <SelectRow<LanguagePref>
          setting="language"
          value={language}
          onChange={setLanguage}
          options={[{ value: "system", label: t("settings.languageSystem") }, ...LOCALES.map((code) => ({ value: code, label: LOCALE_LABELS[code], lang: htmlLangTag(code) }))]}
        />
      </Group>
      <Group title={t("settings.group.input")}>
        <SelectRow
          setting="sendKey"
          value={sendKey}
          onChange={setSendKey}
          options={SEND_KEYS.map((key) => ({ value: key, label: t(`settings.sendKey.${key}`, { mod: isMac ? "⌘" : "Ctrl" }) }))}
        />
      </Group>
      <Group title={t("settings.group.application")} note={canManage ? undefined : t("settings.hostOnly")}>
        <SelectRow<string>
          setting="externalEditor"
          value={settings?.externalEditor ?? "auto"}
          disabled={remoteClient || !settings}
          onChange={(editor) => void update({ externalEditor: editor === "auto" ? null : editor })}
          options={EDITORS.map((id) => ({ value: id, label: t(`settings.editor.${id}`) }))}
        />
        {embeddedCore && !remoteClient ? (
          <>
            <LaunchAtLoginSetting />
            <SwitchRow
              setting="keepRunning"
              checked={settings?.closeToTray ?? false}
              disabled={!settings || saving}
              onChange={(closeToTray) => {
                setSaving(true);
                void update({ closeToTray }).finally(() => setSaving(false));
              }}
            />
          </>
        ) : null}
      </Group>
    </>
  );
}

/** The system's login items are the only record; Verre keeps no copy of this choice. */
function LaunchAtLoginSetting() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    void getLaunchAtLogin().then(setEnabled);
  }, []);
  if (enabled === null) return null;
  return (
    <SwitchRow
      setting="launchAtLogin"
      checked={enabled}
      disabled={saving}
      onChange={(next) => {
        setSaving(true);
        setLaunchAtLogin(next)
          .then(setEnabled)
          .catch((error) => toast.error(errorMessage(error)))
          .finally(() => setSaving(false));
      }}
    />
  );
}
