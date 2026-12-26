import { BellIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { client } from "~/api/client";
import type { PushStatus } from "~/api/bindings/PushStatus";
import type { BadgeClearMode, BadgeScope, NotificationMode, NotificationSettings, NotificationSound } from "~/api/types";
import { useLang, useT } from "~/i18n";
import {
  hasPopup,
  hasSound,
  NOTIFICATION_SOUNDS,
  playNotificationChime,
  resolvedNotificationSettings,
  unlockNotificationAudio,
} from "~/lib/notifications";
import { disablePush, enablePush, pushBlocker } from "~/lib/push";
import { useRemoteDevice, useStore } from "~/state/store";
import { errorMessage, toast } from "~/state/toast";
import { Button } from "../ui/button";
import { ChoiceRow, Group, SelectRow, SwitchRow } from "./kit";
import { useSettings } from "./useSettings";

const MODES: NotificationMode[] = ["off", "notifications", "sound", "notifications_and_sound"];

export function NotificationsSection() {
  const t = useT();
  const { settings, update } = useSettings();
  const remoteClient = useRemoteDevice();
  const notif = resolvedNotificationSettings(settings);
  const canManage = useStore((s) => !remoteClient || !!s.device?.manageHost);
  const disabled = !canManage || !settings;
  const alertsOff = notif.mode === "off";
  const patchNotif = (patch: Partial<NotificationSettings>) => void update({ notifications: patch });
  const playSample = async (sound: NotificationSound) => {
    const result = await playNotificationChime("complete", sound);
    if (result === "failed") toast.error(t("settings.notificationsTestSoundFailed"));
    return result;
  };
  const testAlert = () => {
    if (alertsOff) {
      toast.info(t("settings.notificationsTestOff"));
      return;
    }
    if (hasSound(notif.mode)) {
      void playSample(notif.sound).then((result) => {
        if (result === "scheduled" && notif.mode === "sound") toast.success(t("settings.notificationsTestSound"));
      });
    }
    if (hasPopup(notif.mode)) {
      if (!remoteClient) {
        void client()
          .request("app.notify", {
            title: t("app.name"),
            body: t("settings.notificationsTestBody"),
          })
          .catch((error) => toast.error(errorMessage(error)));
      } else {
        toast.info(t("settings.notificationsTestHost"));
      }
    }
  };
  return (
    <>
      {remoteClient ? <DevicePush /> : null}
      <Group
        title={t("settings.notificationsAlerts")}
        note={canManage ? undefined : t("settings.hostOnly")}
        action={
          <Button size="sm" variant="outline" onClick={testAlert}>
            <BellIcon />
            {t("settings.notificationsTest")}
          </Button>
        }
      >
        <SelectRow<NotificationMode>
          setting="notificationsMode"
          value={notif.mode}
          disabled={disabled}
          onChange={(mode) => {
            if (hasSound(mode)) unlockNotificationAudio();
            patchNotif({ mode });
          }}
          options={MODES.map((mode) => ({ value: mode, label: t(`settings.notificationsMode.${mode}`) }))}
        />
        {hasSound(notif.mode) ? (
          <SelectRow<NotificationSound>
            setting="notificationsSound"
            value={notif.sound}
            disabled={disabled}
            keepOpen
            onChange={(sound) => {
              void playSample(sound);
              patchNotif({ sound });
            }}
            options={NOTIFICATION_SOUNDS.map((sound) => ({ value: sound, label: t(`settings.notificationsSound.${sound}`) }))}
          />
        ) : null}
        {!alertsOff ? (
          <SwitchRow setting="notificationsBackgroundOnly" checked={notif.backgroundOnly} disabled={disabled} onChange={(backgroundOnly) => patchNotif({ backgroundOnly })} />
        ) : null}
      </Group>
      {!alertsOff ? (
        <Group title={t("settings.notificationsEvents")}>
          <SwitchRow setting="notificationsOnComplete" checked={notif.onComplete} disabled={disabled} onChange={(onComplete) => patchNotif({ onComplete })} />
          <SwitchRow setting="notificationsOnInput" checked={notif.onInput} disabled={disabled} onChange={(onInput) => patchNotif({ onInput })} />
          <SwitchRow setting="notificationsOnError" checked={notif.onError} disabled={disabled} onChange={(onError) => patchNotif({ onError })} />
        </Group>
      ) : null}
      <Group title={t("settings.notificationsBadgeGroup")}>
        <SwitchRow setting="notificationsBadge" checked={notif.badgeEnabled} disabled={disabled} onChange={(badgeEnabled) => patchNotif({ badgeEnabled })} />
        {notif.badgeEnabled ? (
          <>
            <ChoiceRow<BadgeScope>
              setting="notificationsBadgeScope"
              value={notif.badgeScope}
              disabled={disabled}
              onChange={(badgeScope) => patchNotif({ badgeScope })}
              options={[
                { value: "attention", label: t("settings.notificationsBadgeScope.attention") },
                { value: "needs_input", label: t("settings.notificationsBadgeScope.needs_input") },
              ]}
            />
            <ChoiceRow<BadgeClearMode>
              setting="notificationsBadgeClear"
              value={notif.badgeClear}
              disabled={disabled}
              onChange={(badgeClear) => patchNotif({ badgeClear })}
              options={[
                { value: "on_thread_open", label: t("settings.notificationsBadgeClear.on_thread_open") },
                { value: "on_window_focus", label: t("settings.notificationsBadgeClear.on_window_focus") },
              ]}
            />
          </>
        ) : null}
      </Group>
    </>
  );
}

const PUSH_BLOCKER_HINTS = {
  "needs-https": "settings.pushNeedsHttps",
  "install-first": "settings.pushInstallFirst",
  unsupported: "settings.pushUnsupported",
  blocked: "settings.pushBlocked",
} as const;

/** The one notification choice a paired device makes for itself: push to this browser. */
function DevicePush() {
  const t = useT();
  const lang = useLang();
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    client()
      .request("push.status", {})
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);
  const blocker = pushBlocker(status);
  const subscribed = !!status?.subscribed;
  const toggle = async (on: boolean) => {
    if (!status) return;
    setBusy(true);
    try {
      setStatus(on ? await enablePush(status, lang) : await disablePush());
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Group>
      <SwitchRow
        setting="pushDevice"
        hint={blocker && !subscribed ? t(PUSH_BLOCKER_HINTS[blocker]) : undefined}
        checked={subscribed}
        disabled={busy || !status || (!!blocker && !subscribed)}
        onChange={(on) => void toggle(on)}
      />
    </Group>
  );
}
