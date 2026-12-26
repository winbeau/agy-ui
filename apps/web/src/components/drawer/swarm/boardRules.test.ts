import { expect, it } from "vitest";
import type { SwarmMessage } from "~/api/types";
import { countAfter, dayBreaks, firstBelow, initialOf, mayExceed, nameHue, recipientsOf, startOf } from "./boardRules";

const message = (seq: number, time: string | null = null): SwarmMessage => ({ seq, agent: "a", text: "", time, kind: null, requestId: null, mentions: [] });

it("keeps one colour per name and tells similar names apart", () => {
  expect(nameHue("stage-early")).toBe(nameHue("stage-early"));
  expect(nameHue("stage-early")).not.toBe(nameHue("stage-late"));
  expect(nameHue("")).toBeGreaterThanOrEqual(0);
});

it("takes the first letter or digit as the initial", () => {
  expect(["stage-early", "_7b", "审查", "--"].map(initialOf)).toEqual(["S", "7", "审", "?"]);
});

it("names only members as recipients", () => {
  const names = new Set(["ui", "core", "lead", "all"]);
  expect(recipientsOf(["ui", "types", "lead"], "lead", names)).toEqual(["ui"]);
  expect(recipientsOf(["ui", "all"], "lead", names)).toEqual(["all"]);
  expect(recipientsOf(["media"], "lead", names)).toEqual([]);
});

it("marks where a new day begins", () => {
  const now = new Date(2026, 11, 6, 12).getTime();
  const messages = [message(1, "2026-12-04 23:50:00"), message(2), message(3, "2026-12-05 00:10:00"), message(4, "2026-12-05 09:00:00"), message(5, "2026-12-06 08:00:00")];
  expect(dayBreaks(messages, now).map((time) => time !== null)).toEqual([true, false, true, false, true]);
  expect(dayBreaks(messages.slice(4), now)).toEqual([null]);
});

it("counts the messages after one", () => {
  const messages = [message(1), message(4), message(5)];
  expect([0, 1, 4, 5].map((seq) => countAfter(messages, seq))).toEqual([3, 2, 1, 0]);
});

it("suspects only text that could overflow", () => {
  expect(mayExceed("one line", 8)).toBe(false);
  expect(mayExceed("x".repeat(400), 8)).toBe(true);
  expect(mayExceed("- item\n".repeat(9), 8)).toBe(true);
});

it("finds the first row below an edge", () => {
  const bottoms = [10, 20, 30, 40];
  const find = (edge: number) => firstBelow(bottoms.length, (index) => bottoms[index]!, edge);
  expect([0, 10, 25, 40].map(find)).toEqual([0, 1, 2, 4]);
});

it("draws only the start of a long post", () => {
  expect(startOf("short", 5)).toBeNull();
  expect(startOf(Array.from({ length: 9 }, () => "line").join("\n"), 5)).toBeNull();
  const report = Array.from({ length: 200 }, (_, index) => `line ${index}`).join("\n\n");
  expect(startOf(report, 5)!.split("\n\n")).toHaveLength(9);
  const paragraph = "word ".repeat(1000);
  const start = startOf(paragraph, 5)!;
  expect(start.length).toBeLessThanOrEqual(9 * 130);
  expect(start.endsWith("word")).toBe(true);
});
