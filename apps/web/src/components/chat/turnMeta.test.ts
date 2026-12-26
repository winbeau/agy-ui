import { describe, expect, it } from "vitest";
import type { ConfigOption, Item } from "~/api/types";
import { startTime } from "~/lib/format";
import type { Translate } from "~/i18n";
import { en } from "~/i18n/en";
import { zh } from "~/i18n/zh";
import { isDangerChoice, optionText, prepare, recordedLabel } from "./optionChoices";
import { agoText, elapsed, followingTimes, turnMeta } from "./turnMeta";

let ordinal = 0;
const base = (ts: number | null) => ({ id: String(++ordinal), ordinal, ts, turnId: null });
const user = (ts: number | null): Item => ({ ...base(ts), type: "user_message", content: [] });
const end = (model: string | null, effort: string | null, ts: number | null = null, durationMs: number | null = null): Item => ({
  ...base(ts), type: "turn_end", stopReason: "end_turn", usage: null, durationMs, run: { model, effort, thinkingMs: null },
});
const metaOf = (items: Item[]) => {
  const meta = turnMeta(items);
  return items.filter((item) => item.type === "turn_end").map((item) => meta.get(item.id)!);
};

describe("turnMeta", () => {
  it("marks only a known change of model or effort", () => {
    const turns = metaOf([
      user(1), end("opus", "high"),
      user(2), end("opus", "high"),
      user(3), end(null, null),
      user(4), end("opus", "high"),
      user(5), end("sonnet", null),
      user(6), end("sonnet", "low"),
    ]);
    expect(turns.map((turn) => turn.changed)).toEqual([false, false, false, false, true, true]);
  });

  it("starts at the first message, or counts back from the end", () => {
    const old = { ...end(null, null, 9000, 4000), run: undefined } as Item;
    expect(metaOf([user(10), user(20), end(null, null, 50, 5), old, end(null, null)]).map((turn) => turn.startedAt)).toEqual([10, 5000, null]);
  });
});

describe("followingTimes", () => {
  const thought = (ts: number | null, turnId: string | null = null): Item => ({ ...base(ts), turnId, type: "reasoning", text: "x", streaming: false });
  const endsOf = (items: Item[]) => {
    const times = followingTimes(items);
    return items.map((item) => times.get(item.id));
  };

  it("ends a step where the next one of its turn begins", () => {
    expect(endsOf([user(1), thought(2), thought(5), end(null, null, 9), user(20), thought(21)])).toEqual([2, 5, 9, undefined, 21, undefined]);
  });

  it("knows no end across turns or without a time", () => {
    expect(endsOf([thought(1), user(2)])).toEqual([undefined, undefined]);
    expect(endsOf([thought(1), thought(null), thought(3)])).toEqual([undefined, 3, undefined]);
    expect(endsOf([thought(1, "a"), thought(2, "b")])).toEqual([undefined, undefined]);
  });

  it("counts a message that steers the running turn", () => {
    const steer = (ts: number): Item => ({ ...user(ts), turnId: "a" });
    expect(endsOf([steer(1), thought(2, "a"), steer(4), thought(6, "a")])).toEqual([2, 4, 6, undefined]);
  });

  it("invents no duration", () => {
    expect([elapsed(1000, 39_000), elapsed(1000, 1200), elapsed(1000, 1000), elapsed(1000, 5), elapsed(null, 5), elapsed(1, undefined)]).toEqual([
      38_000, 1000, null, null, null, null,
    ]);
  });
});

describe("agoText", () => {
  const inEnglish: Translate = (key, vars) => en[key].replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name]));
  const now = new Date(2026, 11, 23, 18, 0).getTime();
  const ago = (ms: number) => agoText(now - ms, inEnglish, now, "en");

  it("leaves now and dates alone", () => {
    expect(ago(1000)).toBe("just now");
    expect(ago(5 * 60_000)).toBe("5m ago");
    expect(ago(29 * 86_400_000)).toBe("4w ago");
    expect(ago(60 * 86_400_000)).toBe("Oct 24");
  });
});

describe("recordedLabel", () => {
  const option = (category: ConfigOption["category"], name: string, value: string): ConfigOption => ({
    id: category, name: category, description: null, category, currentValue: value,
    choices: [{ value, name, description: null, group: null, danger: false }],
  });

  const inEnglish: Translate = (key) => en[key];
  const inChinese: Translate = (key) => zh[key];

  it("prefers the agent's name and otherwise reads the recorded value", () => {
    expect(recordedLabel(option("model", "GPT-6.3 Astra", "gpt-6.3-astra"), "gpt-6.3-astra", inEnglish)).toBe("GPT-6.3 Astra");
    expect(recordedLabel(undefined, "gpt-6.3-astra", inEnglish)).toBe("gpt-6.3-astra");
    expect(recordedLabel(option("model", "Default", "default"), "claude-opus-5-6", inEnglish)).toBe("Opus 5.6");
    expect(recordedLabel(undefined, "claude-haiku-4-5-20251001", inEnglish)).toBe("Haiku 4.5");
    expect(recordedLabel(option("thought_level", "low", "low"), "xhigh", inEnglish)).toBe("Extra high");
    expect(recordedLabel(undefined, "xhigh", inChinese)).toBe("超高");
  });

  it("translates common wording and leaves an agent's own as it is", () => {
    const label = (category: ConfigOption["category"], name: string, value: string, t = inChinese) => prepare(option(category, name, value), t)[0]!.label;
    expect(label("mode", "bypassPermissions", "bypassPermissions")).toBe("跳过权限检查");
    expect(label("mode", "Bypass Permissions", "bypass")).toBe("跳过权限检查");
    expect(label("mode", "Bypass Permissions", "bypass", inEnglish)).toBe("Bypass Permissions");
    expect(label("mode", "dontAsk", "dontAsk", inEnglish)).toBe("Don't ask");
    expect(label("mode", "Quick Spec", "quick-spec")).toBe("Quick Spec");
    expect(label("model", "Auto", "auto")).toBe("Auto");
    expect(optionText(inChinese, "Sandbox profile")).toBe("沙箱权限");
    expect(optionText(inChinese, "A setting of its own")).toBe("A setting of its own");
  });

  it("still flags a translated choice that relaxes safeguards", () => {
    const access = option("mode", "Full access", ":danger-full-access");
    expect(isDangerChoice(access, access.choices[0]!)).toBe(true);
    expect(prepare(access, inChinese)[0]).toMatchObject({ label: "完全访问", danger: true });
  });

  it("knows each English wording once", () => {
    const words = Object.entries(en).filter(([key]) => key.startsWith("option.")).map(([, text]) => text.toLowerCase());
    expect(new Set(words).size).toBe(words.length);
  });
});

describe("startTime", () => {
  it("adds the date unless it is today", () => {
    const now = new Date(2026, 11, 23, 18, 0);
    expect(startTime(new Date(2026, 11, 23, 9, 5).getTime(), "en", now)).toBe("09:05");
    expect(startTime(new Date(2026, 11, 22, 9, 5).getTime(), "en", now)).toBe("Dec 22, 09:05");
    expect(startTime(new Date(2025, 0, 2, 9, 5).getTime(), "en", now)).toBe("Jan 2, 2025, 09:05");
  });
});
