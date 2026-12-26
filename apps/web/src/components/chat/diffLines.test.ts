import { describe, expect, it } from "vitest";
import { type SplitRow, diffLines, hunkContext, ignoreWhitespace, numberLines, pairLines } from "./diffLines";

const unified = (text: string) => numberLines(diffLines({ type: "diff", path: "f", oldText: null, newText: null, unified: text }));
const side = (line: { kind: string; text: string; oldNo: number | null; newNo: number | null } | null, number: "oldNo" | "newNo") =>
  line && `${line[number]} ${line.text}`;
const shown = (rows: SplitRow[]) => rows.map((row) => ("hunk" in row ? row.hunk : [side(row.left, "oldNo"), side(row.right, "newNo")]));

describe("pairLines", () => {
  it("sets a replaced block beside what replaced it and leaves the rest blank", () => {
    expect(shown(pairLines(unified("@@ -1,4 +1,3 @@\n top\n-one\n-two\n-three\n+ONE\n+TWO\n")))).toEqual([
      "@@ -1,4 +1,3 @@",
      ["1 top", "1 top"],
      ["2 one", "2 ONE"],
      ["3 two", "3 TWO"],
      ["4 three", null],
    ]);
  });

  it("leaves the old side blank for a pure insertion", () => {
    expect(shown(pairLines(unified("@@ -5,2 +5,4 @@\n a\n+x\n+y\n b\n"))).slice(1)).toEqual([
      ["5 a", "5 a"],
      [null, "6 x"],
      [null, "7 y"],
      ["6 b", "8 b"],
    ]);
  });

  it("leaves the new side blank for a pure deletion", () => {
    expect(shown(pairLines(unified("@@ -5,3 +5,1 @@\n a\n-x\n-y\n"))).slice(1)).toEqual([
      ["5 a", "5 a"],
      ["6 x", null],
      ["7 y", null],
    ]);
  });

  it("keeps a missing final newline on the side it belongs to", () => {
    const end = "\\ No newline at end of file";
    expect(shown(pairLines(unified(`@@ -1 +1 @@\n-a\n${end}\n+b\n${end}\n`))).slice(1)).toEqual([["1 a", "1 b"], [`null ${end}`, `null ${end}`]]);
  });

  it("does not pair changes across unchanged lines", () => {
    expect(shown(pairLines(unified("@@ -1,3 +1,3 @@\n-x\n keep\n+y\n"))).slice(1)).toEqual([["1 x", null], ["2 keep", "1 keep"], [null, "2 y"]]);
  });
});

describe("ignoreWhitespace", () => {
  const kept = (text: string) => ignoreWhitespace(unified(text)).map((line) => [line.kind, line.oldNo, line.newNo, line.text]);

  it("turns a pair that differs only in whitespace into context, with both numbers", () => {
    expect(kept("@@ -1,3 +1,4 @@\n-if x:\n-  a = 1\n+if y:\n+    a = 1\n+    b = 2\n end\n")).toEqual([
      ["hunk", null, null, "@@ -1,3 +1,4 @@"],
      ["del", 1, null, "if x:"],
      ["add", null, 1, "if y:"],
      ["ctx", 2, 2, "    a = 1"],
      ["add", null, 3, "    b = 2"],
      ["ctx", 3, 4, "end"],
    ]);
  });

  it("drops a hunk that changed nothing else", () => {
    expect(kept("@@ -1 +1 @@\n-a\n+ a\n@@ -9 +9 @@\n-b\n+c\n").map(([kind]) => kind)).toEqual(["hunk", "del", "add"]);
    expect(kept("@@ -1 +1 @@\n-a\n+ a\n")).toEqual([]);
  });
});

describe("numberLines", () => {
  it("restarts at every hunk header", () => {
    const lines = unified("diff --git a/f b/f\nindex 1..2 100644\n--- a/f\n+++ b/f\n@@ -1,2 +1,3 @@\n a\n+b\n c\n@@ -40,2 +41 @@ fn main() {\n-d\n e\n\\ No newline at end of file\n");
    expect(lines.map((line) => [line.kind, line.oldNo, line.newNo])).toEqual([
      ["hunk", null, null],
      ["ctx", 1, 1],
      ["add", null, 2],
      ["ctx", 2, 3],
      ["hunk", null, null],
      ["del", 40, null],
      ["ctx", 41, 41],
      ["ctx", null, null],
    ]);
  });

  it("counts from the first line of a new file and claims nothing for a header without numbers", () => {
    expect(numberLines([{ kind: "add", text: "a" }, { kind: "add", text: "b" }]).map((line) => line.newNo)).toEqual([1, 2]);
    expect(unified("@@ def run():\n-a\n+b\n").map((line) => [line.oldNo, line.newNo])).toEqual([[null, null], [null, null], [null, null]]);
  });
});

describe("diffLines", () => {
  it("keeps Git's file headers out of the text", () => {
    expect(unified("diff --git a/f b/f\nnew file mode 100644\nindex 0..1\n--- /dev/null\n+++ b/f\n@@ -0,0 +1 @@\n+a\n").map((line) => line.text)).toEqual(["@@ -0,0 +1 @@", "a"]);
    expect(unified("diff --git a/f b/f\nold mode 100644\nnew mode 100755\n")).toEqual([]);
  });
});

describe("hunkContext", () => {
  it("is what follows the line numbers", () => {
    expect(hunkContext("@@ -40,2 +41 @@ fn main() {")).toBe("fn main() {");
    expect(hunkContext("@@ -1 +1 @@")).toBe("");
    expect(hunkContext("@@ def run():")).toBe("def run():");
  });
});
