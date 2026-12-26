import { useEffect, useState } from "react";
import { useT } from "~/i18n";
import {
  type BypassMemoryScope,
  type SidebarOrder,
  type UsageDisplay,
  setBypassMemoryScope,
  setComposerShowContext,
  setComposerShowLimits,
  setHideDisabledAgentHistory,
  setSidebarActivityDays,
  setSidebarOrder,
  setUsageDisplay,
  usePrefs,
} from "~/state/prefs";
import { useCanManageHost, useStore } from "~/state/store";
import { Input } from "../ui/primitives";
import { Segmented } from "../ui/segmented";
import { ChoiceRow, Group, Row, SwitchRow } from "./kit";
import { useSettings } from "./useSettings";

export function ThreadsSection() {
  const t = useT();
  const showLimits = usePrefs((s) => s.composerShowLimits);
  const usageDisplay = usePrefs((s) => s.usageDisplay);
  const showContext = usePrefs((s) => s.composerShowContext);
  const sidebarOrder = usePrefs((s) => s.sidebarOrder);
  const hideDisabled = usePrefs((s) => s.hideDisabledAgentHistory);
  const bypassMemoryScope = usePrefs((s) => s.bypassMemoryScope);
  return (
    <>
      <Group title={t("settings.usageLimits")}>
        <ChoiceRow<"off" | UsageDisplay>
          setting="composerShowLimits"
          value={showLimits ? usageDisplay : "off"}
          onChange={(value) => {
            setComposerShowLimits(value !== "off");
            if (value !== "off") setUsageDisplay(value);
          }}
          options={[
            { value: "off", label: t("settings.usageDisplay.off") },
            { value: "remaining", label: t("settings.usageDisplay.remaining") },
            { value: "used", label: t("settings.usageDisplay.used") },
          ]}
        />
        <SwitchRow setting="composerShowContext" checked={showContext} onChange={setComposerShowContext} />
      </Group>
      <Group title={t("settings.sidebarHistory")}>
        <ChoiceRow<SidebarOrder>
          setting="sidebarOrder"
          value={sidebarOrder}
          onChange={setSidebarOrder}
          options={[
            { value: "projects", label: t("settings.sidebarOrder.projects") },
            { value: "quickChats", label: t("settings.sidebarOrder.quickChats") },
          ]}
        />
        <Row setting="activityWindow">
          <ActivityWindow />
        </Row>
        <SwitchRow setting="hideDisabledHistory" checked={hideDisabled} onChange={setHideDisabledAgentHistory} />
      </Group>
      <Group title={t("settings.titles")}>
        <AutoTitleSetting />
      </Group>
      <Group title={t("settings.permissions")}>
        <ChoiceRow<BypassMemoryScope>
          setting="bypassMemory"
          value={bypassMemoryScope}
          onChange={setBypassMemoryScope}
          options={[
            { value: "project", label: t("settings.bypassMemory.project") },
            { value: "global", label: t("settings.bypassMemory.global") },
          ]}
        />
      </Group>
    </>
  );
}

const PRESET_DAYS = [7, 14, 30, 0];

function ActivityWindow() {
  const t = useT();
  const days = usePrefs((s) => s.sidebarActivityDays);
  const [custom, setCustom] = useState(!PRESET_DAYS.includes(days));
  const [draft, setDraft] = useState(String(days));
  useEffect(() => setDraft(String(days)), [days]);
  const commit = () => {
    const value = Math.round(Number(draft));
    if (Number.isFinite(value) && value > 0 && value !== days) setSidebarActivityDays(Math.min(value, 3650));
    else setDraft(String(days));
  };
  return (
    <>
      {custom ? (
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <Input
            type="number"
            min={1}
            max={3650}
            value={draft}
            aria-label={t("settings.activityCustomDays")}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => event.key === "Enter" && commit()}
            className="w-16 text-right tabular-nums"
          />
          {t("settings.activityDaysUnit")}
        </span>
      ) : null}
      <Segmented<string>
        label={t("settings.activityWindow")}
        value={custom ? "custom" : String(days)}
        onChange={(value) => {
          setCustom(value === "custom");
          if (value !== "custom") setSidebarActivityDays(Number(value));
        }}
        options={[
          { value: "7", label: t("settings.activityDays", { n: 7 }) },
          { value: "14", label: t("settings.activityDays", { n: 14 }) },
          { value: "30", label: t("settings.activityDays", { n: 30 }) },
          { value: "0", label: t("settings.activityAll") },
          { value: "custom", label: t("settings.activityCustom") },
        ]}
      />
    </>
  );
}

/** Off by default: each title is a model request on the user's account that the user did not type. */
function AutoTitleSetting() {
  const t = useT();
  const { settings, update } = useSettings();
  const canManage = useCanManageHost();
  const agents = useStore((s) => s.agents);
  const [saving, setSaving] = useState(false);
  const capable = agents
    .filter((agent) => agent.installed && agent.capabilities.sessionManagement.autoTitle)
    .map((agent) => agent.name);
  const names = { agents: capable.join(", ") };
  return (
    <SwitchRow
      setting="autoTitle"
      host
      label={t(capable.length ? "settings.autoTitleFor" : "settings.autoTitle", names)}
      hint={capable.length ? t("settings.autoTitleHint", names) : t("settings.autoTitleNone")}
      checked={settings?.autoTitle ?? false}
      disabled={!settings || saving || !canManage || (!capable.length && !settings.autoTitle)}
      onChange={(autoTitle) => {
        setSaving(true);
        void update({ autoTitle }).finally(() => setSaving(false));
      }}
    />
  );
}
