import { describe, expect, it, vi } from "vitest";
import { en } from "~/i18n/en";
import { fr } from "~/i18n/fr";
import { zh } from "~/i18n/zh";
import type { Translate } from "~/i18n";

vi.hoisted(() => {
  const listen = () => undefined;
  Object.assign(globalThis, {
    window: globalThis,
    addEventListener: listen,
    matchMedia: () => ({ matches: false, addEventListener: listen }),
    localStorage: { getItem: () => null, setItem: listen, removeItem: listen },
    location: { search: "", pathname: "/", hash: "" },
    document: { documentElement: { dataset: {}, classList: { toggle: listen }, style: { setProperty: listen, removeProperty: listen } }, querySelector: () => null },
  });
});

const { COMMANDS } = await import("~/lib/keyboard");
const { SECTION_GROUPS, SEARCHED, SETTINGS, shortcutSetting } = await import("./catalog");
const { searchEntries, searchSettings } = await import("./search");

const translate = (messages: Partial<Record<string, string>>) => ((key: string) => messages[key] ?? key) as Translate;
const desktop = { desktop: true, paired: false };
const find = (query: string, messages: Partial<Record<string, string>> = en, places = desktop) =>
  searchSettings(searchEntries(translate(messages), places), query).map((entry) => entry.setting ?? entry.section);

describe("settings search", () => {
  it("finds a setting by its label, its hint and a related word", () => {
    expect(find("wrap code")).toEqual(["codeWrap"]);
    expect(find("starts a new line")).toEqual(["sendKey"]);
    expect(find("ocean")).toEqual(["themes"]);
    expect(find("quote selected")).toEqual([shortcutSetting("quoteSelection")]);
  });

  it("puts labels that start with the query before other labels, and those before hints", () => {
    const found = find("font");
    expect(found[0]).toBe("fontStyle");
    expect(found.indexOf("interfaceFont")).toBeLessThan(found.indexOf("appearance"));
  });

  it("wants every word, in any order, whatever the case", () => {
    expect(find("DIFFS wrap")).toEqual(["codeWrap"]);
    expect(find("wrap nonsense")).toEqual([]);
    expect(find("  ")).toEqual([]);
  });

  it("reads the language of the window and ignores accents", () => {
    expect(find("theme", fr)).toContain("themes");
    expect(find("外部编辑器", zh)).toEqual(["externalEditor"]);
    expect(find("external editor", zh)).toEqual([]);
  });

  it("leaves out what this window does not have", () => {
    const settings = (places: typeof desktop) => searchEntries(translate(en), places).map((entry) => entry.setting);
    expect(settings(desktop)).toContain("launchAtLogin");
    expect(settings(desktop)).not.toContain("pushDevice");
    expect(settings({ desktop: false, paired: false })).not.toContain("launchAtLogin");
    const paired = settings({ desktop: false, paired: true });
    expect(paired).toContain("pushDevice");
    expect(paired).not.toContain("pairDevice");
  });

  it("covers every section and every shortcut, and falls back only on rows that exist", () => {
    const sections = SECTION_GROUPS.flatMap((group) => group.sections);
    const entries = searchEntries(translate(en), desktop);
    expect(entries.filter((entry) => entry.setting === null).map((entry) => entry.section)).toEqual(sections);
    expect(SEARCHED.filter(([, info]) => info.section === "keyboard")).toHaveLength(COMMANDS.length);
    // The agent's card is the one row that is no setting by itself.
    const rows = new Set([...Object.keys(SETTINGS), "agent"]);
    for (const [, info] of SEARCHED) if (info.under) expect(rows).toContain(info.under);
  });
});
