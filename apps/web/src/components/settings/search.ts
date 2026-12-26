import type { Translate } from "~/i18n";
import type { SettingsSection } from "~/state/store";
import { SEARCHED, SECTION_GROUPS } from "./catalog";

export interface SearchEntry {
  /** The row to go to, or null for the top of the section. */
  setting: string | null;
  /** The row to go to while that one is not on the page. */
  under?: string;
  section: SettingsSection;
  label: string;
  hint?: string;
  /** What else finds it; matched, never shown. */
  also: string;
}

/** Everything the search can find, as this window words it and with nothing it does not have. */
export function searchEntries(t: Translate, places: { desktop: boolean; paired: boolean }): SearchEntry[] {
  const here = { desktop: places.desktop && !places.paired, paired: places.paired, unpaired: !places.paired };
  const found = SEARCHED.filter(([, info]) => !info.only || here[info.only]);
  return SECTION_GROUPS.flatMap(({ sections }) => sections).flatMap((section): SearchEntry[] => [
    { setting: null, section, label: t(`settings.${section}`), hint: t(`settings.${section}Description`), also: "" },
    ...found
      .filter(([, info]) => info.section === section)
      .map(([setting, info]) => ({
        setting,
        under: info.under,
        section,
        label: t(info.label),
        hint: info.hint && t(info.hint),
        also: [t(`settings.${section}`), ...(info.also ?? []).map((key) => t(key))].join("\n"),
      })),
  ]);
}

/** Case, accents and width make no difference: "theme" finds "Thème". */
function fold(text: string) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
}

/** The entries that contain every word of the query. Labels that start with it come first, then
 * other labels, then what only the hint or a related word explains. */
export function searchSettings(entries: SearchEntry[], query: string): SearchEntry[] {
  const wanted = fold(query).trim();
  if (!wanted) return [];
  const words = wanted.split(/\s+/);
  return entries
    .flatMap((entry) => {
      const label = fold(entry.label);
      const text = `${label}\n${fold(entry.hint ?? "")}\n${fold(entry.also)}`;
      if (!words.every((word) => text.includes(word))) return [];
      return [{ entry, rank: label.startsWith(wanted) ? 0 : words.every((word) => label.includes(word)) ? 1 : 2 }];
    })
    .sort((a, b) => a.rank - b.rank)
    .map(({ entry }) => entry);
}
