import { expect, it } from "vitest";
import { type DiffContent, countMatches, diffRows, knowsLines } from "./diffRows";

const block = (patch: Partial<DiffContent>): DiffContent => ({ type: "diff", path: "a.ts", oldText: null, newText: null, unified: null, ...patch });
const PATCH = block({ unified: "@@ -1,3 +1,3 @@ find me\n find\n-old Find find\n+new find\n  tail\n" });
const plain = { split: false, hideWhitespace: false };

it("counts every match in either shape, and an unchanged line once", () => {
  expect(countMatches(diffRows(PATCH, plain), "FIND")).toBe(4);
  expect(countMatches(diffRows(PATCH, { split: true, hideWhitespace: false }), "find")).toBe(4);
  expect(countMatches(diffRows(PATCH, plain), " ")).toBe(0);
});

it("keeps the rows of a diff until another shape is asked for", () => {
  const rows = diffRows(PATCH, plain);
  expect(diffRows(PATCH, plain)).toBe(rows);
  expect(diffRows(PATCH, { split: true, hideWhitespace: false })).not.toBe(rows);
});

it("knows line numbers only from a patch or a whole file", () => {
  expect([PATCH, block({ newText: "x" }), block({ oldText: "a", newText: "b" })].map(knowsLines)).toEqual([true, true, false]);
});
