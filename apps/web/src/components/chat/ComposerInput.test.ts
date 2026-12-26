import { expect, it } from "vitest";
import { insertQuote } from "~/lib/quote";
import { draftPieces } from "./ComposerInput";

it("marks quotes and whole mentions, and leaves plain drafts to the text area", () => {
  expect(draftPieces("hello @src", [], [])).toBeNull();
  const { text, quotes } = insertQuote({ text: "see", quotes: [] }, 3, 3, "a b");
  const pieces = draftPieces(`${text}and @src/a.ts, not @src/a.tsx`, quotes, ["src/a.ts"])!;
  expect(pieces.map((piece) => [piece.kind, piece.text])).toEqual([
    [undefined, "see "],
    ["quote", "❝a\u00a0b"],
    [undefined, " and "],
    ["mention", "@src/a.ts"],
    [undefined, ", not @src/a.tsx"],
  ]);
  expect(pieces.map((piece) => piece.text).join("")).toBe(`${text}and @src/a.ts, not @src/a.tsx`);
});
