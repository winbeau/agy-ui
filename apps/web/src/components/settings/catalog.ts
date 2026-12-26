import {
  BellIcon,
  BotIcon,
  GlobeIcon,
  HardDriveIcon,
  InfoIcon,
  KeyboardIcon,
  type LucideIcon,
  MessageSquareIcon,
  MicIcon,
  PaletteIcon,
  SettingsIcon,
} from "lucide-react";
import type { MessageKey } from "~/i18n/en";
import { COMMANDS, type CommandId } from "~/lib/keyboard";
import type { SettingsSection } from "~/state/store";
import { BUILT_IN_THEMES } from "~/styles/themes";

export const SECTION_GROUPS: { label: MessageKey; sections: SettingsSection[] }[] = [
  { label: "settings.group.preferences", sections: ["general", "appearance", "voice", "keyboard", "notifications"] },
  { label: "settings.group.agent", sections: ["agents", "threads"] },
  { label: "settings.group.system", sections: ["remote", "storage", "about"] },
];

export const SECTION_ICONS: Record<SettingsSection, LucideIcon> = {
  general: SettingsIcon,
  appearance: PaletteIcon,
  voice: MicIcon,
  keyboard: KeyboardIcon,
  notifications: BellIcon,
  agents: BotIcon,
  threads: MessageSquareIcon,
  remote: GlobeIcon,
  storage: HardDriveIcon,
  about: InfoIcon,
};

/** Whose settings a section holds while another host is shown. A section left out marks the rows
 * that belong to the host. */
export const SECTION_OWNER: Partial<Record<SettingsSection, "host" | "device">> = {
  appearance: "device",
  notifications: "device",
  keyboard: "device",
  agents: "host",
  voice: "device",
  remote: "device",
  storage: "host",
};

/** Where a setting exists: in the desktop app, on a paired device, or anywhere but on one. */
type Place = "desktop" | "paired" | "unpaired";

interface SettingInfo {
  section: SettingsSection;
  label: MessageKey;
  hint?: MessageKey;
  /** What else finds it. */
  also?: readonly MessageKey[];
  only?: Place;
  /** The row to show while this one is not on the page, for one because it is switched off. */
  under?: string;
}

const settings = {
  language: { section: "general", label: "settings.language" },
  sendKey: { section: "general", label: "settings.sendKey", hint: "settings.sendKeyHint" },
  externalEditor: { section: "general", label: "settings.externalEditor", hint: "settings.externalEditorHint" },
  launchAtLogin: { section: "general", label: "settings.launchAtLogin", hint: "settings.launchAtLoginHint", only: "desktop" },
  keepRunning: { section: "general", label: "settings.keepRunning", hint: "settings.keepRunningHint", only: "desktop" },

  theme: { section: "appearance", label: "settings.theme", also: ["settings.themeLight", "settings.themeDark", "settings.themeSystem"] },
  themes: { section: "appearance", label: "settings.themes", also: BUILT_IN_THEMES.map((theme) => theme.nameKey) },
  customThemes: { section: "appearance", label: "settings.customThemes", hint: "settings.customThemesHint", also: ["theme.new", "theme.import"] },
  paperGrain: { section: "appearance", label: "settings.paperGrain", hint: "settings.paperGrainHint" },
  fontScale: { section: "appearance", label: "settings.fontScale" },
  fontStyle: { section: "appearance", label: "settings.fontStyle", hint: "settings.fontStyleHint" },
  chatWidth: { section: "appearance", label: "settings.chatWidth" },
  interfaceFont: { section: "appearance", label: "settings.interfaceFont", hint: "settings.interfaceFontHint" },
  codeFont: { section: "appearance", label: "settings.codeFont", hint: "settings.codeFontHint" },
  codeWrap: { section: "appearance", label: "settings.codeWrap", hint: "settings.codeWrapHint" },

  voiceModels: { section: "voice", label: "voice.models" },
  voiceAcceleration: { section: "voice", label: "voice.acceleration", hint: "voice.accelerationHint", under: "voiceModels" },
  voiceLanguage: { section: "voice", label: "voice.language", under: "voiceModels" },
  voiceDeveloperTerms: { section: "voice", label: "voice.developerTerms", hint: "voice.developerTermsHint" },
  voiceFillers: { section: "voice", label: "voice.removeFillers", hint: "voice.removeFillersHint" },
  voiceTerms: { section: "voice", label: "voice.terms", hint: "voice.termsHint" },
  voiceCleanup: { section: "voice", label: "voice.cleanupMode", also: ["voice.cleanup", "voice.cleanupMode.clean.hint", "voice.cleanupMode.polish.hint"] },
  voiceCleanupProvider: { section: "voice", label: "voice.cleanupProvider", under: "voiceCleanup" },
  voiceCleanupUrl: { section: "voice", label: "voice.cleanupUrl", hint: "voice.cleanupUrlHint", under: "voiceCleanup" },
  voiceCleanupInstructions: { section: "voice", label: "voice.cleanupInstructions", under: "voiceCleanup" },
  voiceEndpoint: { section: "voice", label: "voice.endpointUrl", hint: "voice.endpointUrlHint" },

  pushDevice: { section: "notifications", label: "settings.pushDevice", hint: "settings.pushHint", only: "paired" },
  notificationsMode: { section: "notifications", label: "settings.notificationsMode", hint: "settings.notificationsHint" },
  notificationsSound: { section: "notifications", label: "settings.notificationsSound", under: "notificationsMode" },
  notificationsBackgroundOnly: { section: "notifications", label: "settings.notificationsBackgroundOnly", hint: "settings.notificationsBackgroundOnlyHint", under: "notificationsMode" },
  notificationsOnComplete: { section: "notifications", label: "settings.notificationsOnComplete", also: ["settings.notificationsEvents"], under: "notificationsMode" },
  notificationsOnInput: { section: "notifications", label: "settings.notificationsOnInput", also: ["settings.notificationsEvents"], under: "notificationsMode" },
  notificationsOnError: { section: "notifications", label: "settings.notificationsOnError", also: ["settings.notificationsEvents"], under: "notificationsMode" },
  notificationsBadge: { section: "notifications", label: "settings.notificationsBadge", hint: "settings.notificationsBadgeHint", also: ["settings.notificationsBadgeGroup"] },
  notificationsBadgeScope: { section: "notifications", label: "settings.notificationsBadgeScope", also: ["settings.notificationsBadgeGroup"], under: "notificationsBadge" },
  notificationsBadgeClear: { section: "notifications", label: "settings.notificationsBadgeClear", also: ["settings.notificationsBadgeGroup"], under: "notificationsBadge" },

  binaryOverride: { section: "agents", label: "settings.binaryOverride", hint: "settings.binaryOverrideHint", under: "agent" },
  extraArgs: { section: "agents", label: "settings.extraArgs", hint: "settings.extraArgsHint", under: "agent" },
  env: { section: "agents", label: "settings.env", hint: "settings.envHint", under: "agent" },
  idleRelease: { section: "agents", label: "settings.idleRelease", hint: "settings.idleReleaseHint" },

  composerShowLimits: { section: "threads", label: "settings.composerShowLimits", hint: "settings.composerShowLimitsHint", also: ["settings.usageLimits"] },
  composerShowContext: { section: "threads", label: "settings.composerShowContext", also: ["settings.usageLimits"] },
  sidebarOrder: { section: "threads", label: "settings.sidebarOrder" },
  activityWindow: { section: "threads", label: "settings.activityWindow", hint: "settings.activityWindowHint" },
  hideDisabledHistory: { section: "threads", label: "settings.hideDisabledHistory", hint: "settings.hideDisabledHistoryHint" },
  autoTitle: { section: "threads", label: "settings.autoTitle", also: ["settings.titles"] },
  bypassMemory: { section: "threads", label: "settings.bypassMemory", hint: "settings.bypassMemoryHint", also: ["settings.permissions"] },

  remoteActive: { section: "remote", label: "settings.remoteActive", only: "unpaired", under: "tailscale" },
  tailscale: { section: "remote", label: "settings.tailscale", hint: "settings.remoteEnableHint", only: "unpaired", under: "remoteActive" },
  lan: { section: "remote", label: "settings.lan", hint: "settings.lanHint", only: "unpaired", under: "remoteActive" },
  remoteProxy: { section: "remote", label: "settings.remoteProxy", also: ["settings.remoteProxyUrl"], only: "unpaired", under: "remoteActive" },
  remoteResume: { section: "remote", label: "settings.remoteResume", hint: "settings.remoteResumeHint", only: "unpaired" },
  pairDevice: { section: "remote", label: "settings.pairDevice", also: ["settings.manageHost"], only: "unpaired", under: "tailscale" },
  devices: { section: "remote", label: "settings.devices" },
  otherHosts: { section: "remote", label: "settings.otherHosts", hint: "settings.hostHint", only: "unpaired" },

  quickChats: { section: "storage", label: "storage.quickChats", hint: "storage.quickChatsHint" },
  voiceFolder: { section: "storage", label: "storage.voice", hint: "storage.voiceHint" },
  data: { section: "storage", label: "storage.data", also: ["storage.index", "storage.browser", "storage.other"] },
  diagnostics: { section: "storage", label: "storage.diagnostics", hint: "storage.diagnosticsHint", under: "data" },
  attachments: { section: "storage", label: "storage.attachments", hint: "storage.attachmentsHint", under: "data" },

  version: { section: "about", label: "settings.version" },
  host: { section: "about", label: "settings.host" },
  protocol: { section: "about", label: "settings.protocol" },
  source: { section: "about", label: "settings.source" },
} as const satisfies Record<string, SettingInfo>;

/** Every setting by the id its row carries. Rows take their label and hint from here and the search
 * reads the same list, so a setting cannot be on a page and missing from the search. */
export const SETTINGS: Record<keyof typeof settings, SettingInfo> = settings;
export type SettingId = keyof typeof settings;

export const shortcutSetting = (id: CommandId) => `shortcut-${id}`;

export const SEARCHED: [id: string, info: SettingInfo][] = [
  ...Object.entries(SETTINGS),
  ...COMMANDS.map(({ id, label }): [string, SettingInfo] => [shortcutSetting(id), { section: "keyboard", label, also: ["settings.shortcuts"] }]),
];
