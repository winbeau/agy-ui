import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { useT } from "~/i18n";
import {
  type ChatWidth,
  type FontScale,
  type FontStyle,
  type ThemePref,
  fontScaleForSize,
  MAX_CHAT_FONT_SIZE,
  MIN_CHAT_FONT_SIZE,
  setChatFontSize,
  setChatWidth,
  setCodeWrap,
  setFontMono,
  setFontSans,
  setFontScale,
  setFontStyle,
  setPaperGrain,
  setTheme,
  usePrefs,
} from "~/state/prefs";
import { Input } from "../ui/primitives";
import { Segmented } from "../ui/segmented";
import { type SettingId } from "./catalog";
import { FontPicker } from "./FontPicker";
import { ChoiceRow, Group, Row, SwitchRow } from "./kit";
import { CustomThemes, ThemeGrid } from "./ThemeStudio";

export function AppearanceSection() {
  const t = useT();
  const theme = usePrefs((s) => s.theme);
  const paperGrain = usePrefs((s) => s.paperGrain);
  const fontStyle = usePrefs((s) => s.fontStyle);
  const chatWidth = usePrefs((s) => s.chatWidth);
  const fontSans = usePrefs((s) => s.fontSans);
  const fontMono = usePrefs((s) => s.fontMono);
  const codeWrap = usePrefs((s) => s.codeWrap);
  return (
    <>
      <Group title={t("settings.group.theme")}>
        <ChoiceRow<ThemePref>
          setting="theme"
          value={theme}
          onChange={setTheme}
          options={[
            { value: "light", label: t("settings.themeLight"), icon: SunIcon },
            { value: "dark", label: t("settings.themeDark"), icon: MoonIcon },
            { value: "system", label: t("settings.themeSystem"), icon: MonitorIcon },
          ]}
        />
        <ThemeGrid />
        <CustomThemes />
        <SwitchRow setting="paperGrain" checked={paperGrain} onChange={setPaperGrain} />
      </Group>
      <Group title={t("settings.readingLayout")}>
        <Row setting="fontScale">
          <TextSize />
        </Row>
        <ChoiceRow<FontStyle>
          setting="fontStyle"
          value={fontStyle}
          onChange={setFontStyle}
          options={[
            { value: "sans", label: t("settings.font.sans") },
            { value: "serif", label: t("settings.font.serif") },
            { value: "mono", label: t("settings.font.mono") },
          ]}
        />
        <ChoiceRow<ChatWidth>
          setting="chatWidth"
          value={chatWidth}
          onChange={setChatWidth}
          options={[
            { value: "standard", label: t("settings.chatWidth.standard") },
            { value: "wide", label: t("settings.chatWidth.wide") },
            { value: "full", label: t("settings.chatWidth.full") },
          ]}
        />
      </Group>
      <Group title={t("settings.typographyCode")}>
        <FontRow setting="interfaceFont" value={fontSans} onChange={setFontSans} />
        <FontRow setting="codeFont" value={fontMono} requireMonospace onChange={setFontMono} />
        <SwitchRow setting="codeWrap" checked={codeWrap} onChange={setCodeWrap} />
      </Group>
    </>
  );
}

function parseFontSize(raw: string): number | null {
  const ascii = raw
    .trim()
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[，．,]/g, ".");
  if (!/^\d+(?:\.\d+)?$/.test(ascii)) return null;
  const parsed = Number(ascii);
  return Number.isFinite(parsed) ? parsed : null;
}

function TextSize() {
  const t = useT();
  const size = usePrefs((s) => s.chatFontSize);
  const [draft, setDraft] = useState<string | null>(null);
  const label = t("settings.fontScale");
  return (
    <>
      <Segmented<FontScale>
        label={label}
        value={(fontScaleForSize(size) ?? "") as FontScale}
        onChange={(scale) => {
          setDraft(null);
          setFontScale(scale);
        }}
        options={[
          { value: "compact", label: t("settings.fontScale.compact") },
          { value: "default", label: t("settings.fontScale.default") },
          { value: "large", label: t("settings.fontScale.large") },
          { value: "xlarge", label: t("settings.fontScale.xlarge") },
        ]}
      />
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Input
          type="text"
          inputMode="decimal"
          value={draft ?? String(size)}
          aria-label={`${label} (${MIN_CHAT_FONT_SIZE}–${MAX_CHAT_FONT_SIZE} px)`}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={(event) => {
            const parsed = parseFontSize(event.currentTarget.value);
            if (parsed !== null) setChatFontSize(parsed);
            setDraft(null);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.blur();
            } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
              event.preventDefault();
              const start = (draft !== null ? parseFontSize(draft) : null) ?? size;
              setDraft(null);
              setChatFontSize(start + (event.key === "ArrowUp" ? 0.5 : -0.5));
            } else if (event.key === "Escape" && draft !== null) {
              event.preventDefault();
              event.stopPropagation();
              setDraft(null);
            }
          }}
          className="w-14 px-2 text-center tabular-nums"
        />
        px
      </span>
    </>
  );
}

function FontRow({ setting, value, requireMonospace, onChange }: { setting: SettingId; value: string; requireMonospace?: boolean; onChange: (next: string) => void }) {
  const t = useT();
  const labelId = useId();
  const [invalid, setInvalid] = useState(false);
  useEffect(() => setInvalid(false), [value]);
  return (
    <Row
      setting={setting}
      labelId={labelId}
      hint={invalid ? <span className="text-warning-foreground">{t(requireMonospace ? "settings.fontInvalidMono" : "settings.fontInvalid")}</span> : undefined}
    >
      <FontPicker
        labelId={labelId}
        value={value}
        defaultLabel={t("settings.fontScale.default")}
        requireMonospace={requireMonospace}
        onChange={onChange}
        onInvalidChange={setInvalid}
      />
    </Row>
  );
}
