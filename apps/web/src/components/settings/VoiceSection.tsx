import { DownloadIcon, Trash2Icon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import type { VoiceSettings } from "~/api/types";
import { useT } from "~/i18n";
import { actions, useRemoteDevice, useStore } from "~/state/store";
import { formatVoiceSize, voiceModelDescription, voiceModelLabel, voiceProgressLabel } from "../chat/VoiceButton";
import { Button } from "../ui/button";
import { Badge, Spinner } from "../ui/primitives";
import { ChoiceRow, CommitText, Field, Group, Notice, Progress, Row, SelectRow, SwitchRow } from "./kit";
import { useSettings } from "./useSettings";

const CLEANUP_MODEL_ID = "cleanup-qwen3-4b";

const CLEANUP_MODES = ["off", "clean", "polish"] as const;
type CleanupMode = (typeof CLEANUP_MODES)[number];
const CLEANUP_PROVIDERS = ["local", "endpoint"] as const;
type CleanupProvider = (typeof CLEANUP_PROVIDERS)[number];

/** The first of the values that is one of the choices. */
function known<T extends string>(choices: readonly T[], fallback: T, ...values: (string | null | undefined)[]): T {
  return values.find((value): value is T => (choices as readonly unknown[]).includes(value)) ?? fallback;
}

const VOICE_LANGUAGES = [
  { value: "zh", label: "中文" },
  { value: "en", label: "English" },
  { value: "ja", label: "日本語" },
  { value: "ko", label: "한국어" },
  { value: "yue", label: "粵語" },
];

const optional = (value: string) => value.trim() || null;

export function VoiceSection() {
  const t = useT();
  const voice = useStore((s) => s.voice);
  const progress = useStore((s) => s.voiceProgress);
  const { settings, update } = useSettings();
  const remoteClient = useRemoteDevice();
  const [pendingModel, setPendingModel] = useState<string | null>(null);
  const editable = !remoteClient && !!settings;

  useEffect(() => {
    void actions.refreshVoice();
  }, []);

  const installing = !!voice?.installing || (!!progress && !progress.done);
  const installingCleanup = installing && (pendingModel === CLEANUP_MODEL_ID || progress?.stage === "downloading cleanup");
  const installingAsr = installing && !installingCleanup;
  const downloaded = progress?.downloadedBytes ?? 0;
  const total = progress?.totalBytes ?? 0;
  const percent = total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : 0;

  const saveVoice = async (patch: Partial<VoiceSettings>): Promise<boolean> => {
    const updated = await update({ voice: patch });
    if (!updated) return false;
    await actions.refreshVoice();
    return true;
  };
  const install = (id: string | undefined) => {
    setPendingModel(id ?? null);
    void actions.installVoice(id).finally(() => setPendingModel(null));
  };

  const models = voice?.models ?? [];
  const busy = remoteClient || installing;
  const saved = settings?.voice;
  const cleanupMode = known<CleanupMode>(CLEANUP_MODES, saved?.cleanupUrl ? "clean" : "off", voice?.cleanupMode, saved?.cleanupMode);
  const cleanupProvider = known<CleanupProvider>(CLEANUP_PROVIDERS, saved?.cleanupUrl ? "endpoint" : "local", voice?.cleanupProvider, saved?.cleanupProvider);
  const language = VOICE_LANGUAGES.some((option) => option.value === saved?.language) ? saved!.language! : "auto";
  const downloading = (
    <Progress percent={percent} label={voiceProgressLabel(t, progress?.stage)} detail={total ? `${formatVoiceSize(downloaded)} / ${formatVoiceSize(total)}` : `${percent}%`} />
  );

  return (
    <>
      {remoteClient ? <Notice>{t("settings.hostOnly")}</Notice> : null}
      <Group setting="voiceModels" action={voice?.mode === "endpoint" ? <Badge variant="info">{t("voice.endpointActive")}</Badge> : undefined}>
        {voice ? (
          <Row setting="voiceAcceleration" hint={voice.acceleratorWarning ? <span className="text-warning-foreground">{voice.acceleratorWarning}</span> : undefined}>
            <Badge
              variant={
                voice.acceleratorWarning ? "warning" : voice.accelerator === "cpu" ? "secondary" : voice.acceleratorVerified ? "success" : "info"
              }
            >
              {t(voice.acceleratorVerified ? "voice.accelerationActive" : "voice.accelerationDetected", { backend: voice.acceleratorLabel })}
            </Badge>
          </Row>
        ) : null}
        {voice && voice.mode === "local" && voice.installed && !voice.vadInstalled ? (
          <Row
            label={
              <span className="flex flex-wrap items-center gap-2">
                <span>{t("voice.vadMissing")}</span>
                <Badge variant="warning">{t("voice.notInstalled")}</Badge>
              </span>
            }
            hint={t("voice.vadMissingHint")}
          >
            <Button size="sm" variant="outline" disabled={busy || voice.supported === false} onClick={() => install(voice.activeModelId)}>
              <DownloadIcon />
              {voice.downloadBytes > 0 ? t("voice.installVad", { size: formatVoiceSize(voice.downloadBytes) }) : t("voice.download")}
            </Button>
          </Row>
        ) : null}
        {models.length === 0 ? <Row label={<span className="text-muted-foreground">{voice ? voice.modelName : t("common.loading")}</span>} /> : null}
        {models.map((model) => (
          <ModelRow
            key={model.id}
            name={voiceModelLabel(t, model)}
            description={voiceModelDescription(t, model)}
            installed={model.installed}
            inUse={model.active}
            installedBytes={model.installedBytes}
            downloadBytes={model.downloadBytes}
            percent={installingAsr && (pendingModel ?? voice?.activeModelId) === model.id ? percent : null}
            suggested={model.active}
            busy={busy}
            supported={voice?.supported !== false}
            onInstall={() => install(model.id)}
            onRemove={() => void actions.uninstallVoice(model.id)}
            onUse={() => void actions.useVoiceModel(model.id)}
          />
        ))}
        {installingAsr ? downloading : null}
        {voice?.error ? <div className="px-3 py-2.5 text-xs text-destructive-foreground">{voice.error}</div> : null}
      </Group>
      <Group title={t("voice.recognition")}>
        {voice?.languageHint ? (
          <SelectRow
            setting="voiceLanguage"
            value={language}
            disabled={!editable}
            onChange={(next) => void saveVoice({ language: next === "auto" ? null : next })}
            options={[{ value: "auto", label: t("voice.languageAuto") }, ...VOICE_LANGUAGES]}
          />
        ) : null}
        <SwitchRow setting="voiceDeveloperTerms" checked={saved?.developerTerms ?? true} disabled={!editable} onChange={(developerTerms) => void saveVoice({ developerTerms })} />
        <SwitchRow setting="voiceFillers" checked={saved?.removeFillers ?? false} disabled={!editable} onChange={(removeFillers) => void saveVoice({ removeFillers })} />
        <Field setting="voiceTerms">
          <CommitText
            multiline
            rows={5}
            label={t("voice.terms")}
            value={(saved?.terms ?? []).join("\n")}
            disabled={!editable}
            placeholder={"Tailscale\n克劳德 = Claude"}
            onCommit={(text) => saveVoice({ terms: text.split("\n").map((line) => line.trim()).filter(Boolean) })}
          />
        </Field>
      </Group>
      <Group title={t("voice.cleanup")}>
        <ChoiceRow<CleanupMode>
          setting="voiceCleanup"
          hint={t(`voice.cleanupMode.${cleanupMode}.hint`)}
          value={cleanupMode}
          disabled={!editable}
          options={CLEANUP_MODES.map((mode) => ({ value: mode, label: t(`voice.cleanupMode.${mode}`) }))}
          onChange={(next) => void saveVoice(next === "off" ? { cleanupMode: "off" } : { cleanupMode: next, cleanupProvider })}
        />
        {cleanupMode !== "off" ? (
          <>
            <ChoiceRow<CleanupProvider>
              setting="voiceCleanupProvider"
              value={cleanupProvider}
              disabled={!editable}
              options={CLEANUP_PROVIDERS.map((provider) => ({ value: provider, label: t(`voice.cleanupProvider.${provider}`) }))}
              onChange={(next) => void saveVoice({ cleanupProvider: next })}
            />
            {cleanupProvider === "local" ? (
              <>
                <ModelRow
                  name={voice?.cleanupModelName ?? "Qwen3-4B Instruct (Q4_K_M)"}
                  description={t("voice.cleanupLocalDesc")}
                  problem={voice?.cleanupSupported === false ? t("voice.cleanupLocalUnsupported") : undefined}
                  installed={voice?.cleanupInstalled ?? false}
                  installedBytes={voice?.cleanupInstalledBytes ?? 0}
                  downloadBytes={voice?.cleanupDownloadBytes ?? 0}
                  percent={installingCleanup ? percent : null}
                  suggested
                  busy={busy}
                  supported={voice?.cleanupSupported !== false}
                  onInstall={() => install(CLEANUP_MODEL_ID)}
                  onRemove={() => void actions.uninstallVoice(CLEANUP_MODEL_ID)}
                />
                {installingCleanup ? downloading : null}
              </>
            ) : (
              <>
                <Field setting="voiceCleanupUrl">
                  <CommitText
                    label={t("voice.cleanupUrl")}
                    value={saved?.cleanupUrl ?? ""}
                    disabled={!editable}
                    placeholder="http://127.0.0.1:11434/v1/chat/completions"
                    onCommit={(value) => saveVoice({ cleanupUrl: optional(value) })}
                  />
                </Field>
                <Field label={t("voice.modelName")}>
                  <CommitText
                    label={t("voice.modelName")}
                    value={saved?.cleanupModel ?? ""}
                    disabled={!editable}
                    placeholder="qwen3:4b"
                    onCommit={(value) => saveVoice({ cleanupModel: optional(value) })}
                  />
                </Field>
              </>
            )}
            <Field setting="voiceCleanupInstructions">
              <CommitText
                multiline
                rows={2}
                label={t("voice.cleanupInstructions")}
                prose
                value={saved?.cleanupInstructions ?? ""}
                disabled={!editable}
                placeholder={t("voice.cleanupInstructionsPlaceholder")}
                onCommit={(value) => saveVoice({ cleanupInstructions: optional(value) })}
              />
            </Field>
          </>
        ) : null}
      </Group>
      <Group title={t("voice.endpointSection")}>
        <Field setting="voiceEndpoint">
          <CommitText
            label={t("voice.endpointUrl")}
            value={saved?.endpointUrl ?? ""}
            disabled={!editable}
            placeholder="http://127.0.0.1:8080/v1/audio/transcriptions"
            onCommit={(value) => saveVoice({ endpointUrl: optional(value) })}
          />
        </Field>
        <Field label={t("voice.modelName")}>
          <CommitText
            label={t("voice.modelName")}
            value={saved?.endpointModel ?? ""}
            disabled={!editable}
            placeholder="whisper-1"
            onCommit={(value) => saveVoice({ endpointModel: optional(value) })}
          />
        </Field>
      </Group>
    </>
  );
}

/** A model that is downloaded, used and removed from here. */
function ModelRow({
  name,
  description,
  problem,
  installed,
  inUse,
  installedBytes,
  downloadBytes,
  percent,
  suggested,
  busy,
  supported,
  onInstall,
  onRemove,
  onUse,
}: {
  name: string;
  description: string;
  problem?: string;
  installed: boolean;
  inUse?: boolean;
  installedBytes: number;
  downloadBytes: number;
  /** How far its download is, or null while it has none. */
  percent: number | null;
  /** Its download is the obvious next step. */
  suggested: boolean;
  busy: boolean;
  supported: boolean;
  onInstall: () => void;
  onRemove: () => void;
  onUse?: () => void;
}) {
  const t = useT();
  const partial = !installed && installedBytes > 0;
  let state: ReactNode;
  if (installed && inUse) state = <Badge variant="success">{t("voice.active")}</Badge>;
  else if (installed) state = <Badge variant={onUse ? "secondary" : "success"}>{t("voice.installed")}</Badge>;
  else if (partial) state = <Badge variant="warning">{t("voice.incomplete")}</Badge>;
  else state = <Badge variant="outline">{t("voice.notInstalled")}</Badge>;
  const facts = [
    description,
    installed ? t("voice.diskUsage", { size: formatVoiceSize(installedBytes) }) : "",
    partial ? t("voice.incompleteHint", { size: formatVoiceSize(installedBytes) }) : "",
    !installed && downloadBytes > 0 ? formatVoiceSize(downloadBytes) : "",
  ];
  const remove = (
    <Button size="sm" variant="destructive-outline" disabled={busy} onClick={onRemove}>
      <Trash2Icon />
      {t("voice.uninstall")}
    </Button>
  );
  return (
    <Row
      label={
        <span className="flex flex-wrap items-center gap-2">
          <span>{name}</span>
          {state}
        </span>
      }
      hint={problem ? <span className="text-warning-foreground">{problem}</span> : facts.filter(Boolean).join(" · ")}
    >
      {percent !== null ? (
        <Button size="sm" disabled>
          <Spinner className="size-3.5" />
          {percent}%
        </Button>
      ) : installed ? (
        <>
          {inUse || !onUse ? null : (
            <Button size="sm" variant="outline" disabled={busy} onClick={onUse}>
              {t("voice.use")}
            </Button>
          )}
          {remove}
        </>
      ) : (
        <>
          <Button size="sm" variant={suggested ? "default" : "outline"} disabled={busy || !supported} onClick={onInstall}>
            <DownloadIcon />
            {t("voice.download")}
          </Button>
          {partial ? remove : null}
        </>
      )}
    </Row>
  );
}
