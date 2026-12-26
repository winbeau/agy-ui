import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { type DiffContent, diffRows } from "./diffRows";

vi.mock("../../chat/highlight", () => ({ useHighlighter: () => (code: string) => `<b>${code}</b>` }));
const { DiffView } = await import("./DiffView");

const rows = (unified: string, split = false) => diffRows({ type: "diff", path: "a.ts", oldText: null, newText: null, unified } as DiffContent, { split, hideWhitespace: false });
const text = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
const PATCH = "@@ -1,2 +1,2 @@\n top\n-one\n+ONE\n@@ -40 +40,2 @@ fn main()\n end\n+more\n";

it("gives each line the number of the side it stands on", () => {
  const shown = text(renderToStaticMarkup(<DiffView rows={rows(PATCH)} path="a.ts" />));
  expect(shown).toBe("|1|top|2|−|one|2|+|ONE|⋯|fn main()|40|end|41|+|more|");
});

it("sets old and new side by side and searches an unchanged line once", () => {
  const html = renderToStaticMarkup(<DiffView rows={rows(PATCH, true)} path="a.ts" />);
  expect(text(html)).toBe("|1|top|1|top|2|−|one|2|+|ONE|⋯|fn main()|40|end|40|end|41|+|more|");
  expect(html.match(/data-find-text/g)).toHaveLength(5);
});

it("shows no gutter when the lines are unknown", () => {
  expect(text(renderToStaticMarkup(<DiffView rows={rows("@@ def run():\n-a\n+b\n")} path="a.py" />))).toBe("|⋯|def run():|−|a|+|b|");
});

it("cuts a long diff into chunks the browser can skip", () => {
  const long = (count: number) => renderToStaticMarkup(<DiffView rows={rows(`@@ -0,0 +1,${count} @@\n${"+x\n".repeat(count)}`)} path="a.ts" />);
  expect(long(399)).not.toContain("content-visibility");
  expect(long(900).match(/content-visibility/g)).toHaveLength(10);
  expect(long(900)).toContain("contain-intrinsic-height:auto 2000px");
});
