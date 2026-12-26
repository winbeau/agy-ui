import { expect, it } from "vitest";
import { alertOf, splitMentions } from "./mentions";

const known = new Set(["ui-1", "lead", "all"]);

it("marks known names at a word start only", () => {
  expect(splitMentions("@ui-1 ask @lead, not a@lead or @ui-10", known)).toEqual([
    { text: "@ui-1", name: "ui-1" },
    { text: " ask " },
    { text: "@lead", name: "lead" },
    { text: ", not a@lead or @ui-10" },
  ]);
  expect(splitMentions("no names", known)).toEqual([{ text: "no names" }]);
});

it("recognises GitHub alerts", () => {
  expect(alertOf("[!WARNING]\nMind the gap")).toEqual({ kind: "warning", body: "Mind the gap" });
  expect(alertOf("[!note]")).toEqual({ kind: "note", body: "" });
  expect(alertOf("Just a [!NOTE] quote")).toBeNull();
});
