import { describe, expect, it } from "vitest";
import type { FsEntry } from "~/api/types";
import { listStep } from "./listKeys";
import { ancestors, joinPath, splitPath } from "./paths";
import { type Folders, flattenTree, pruneOpen, shownFolders, treeStep } from "./treeModel";
import { rowRange } from "./useRowWindow";

const entry = (name: string, isDir = false): FsEntry => ({ name, path: `/w/${name}`, isDir });
const folder = (...entries: FsEntry[]) => ({ entries, loading: false, failure: null });

const folders: Folders = {
  "": folder(entry("src", true), entry("empty", true), entry("a.ts")),
  src: folder(entry("lib", true), entry("b.ts")),
  empty: folder(),
};
const shape = (rows: ReturnType<typeof flattenTree>) => rows.map((row) => `${"  ".repeat(row.depth)}${row.kind === "entry" ? row.path : row.kind}`);

describe("paths", () => {
  it("joins with the separator of the root", () => {
    expect(joinPath("/w/app/", "src/a.ts")).toBe("/w/app/src/a.ts");
    expect(joinPath("/", "etc")).toBe("/etc");
    expect(joinPath("D:\\Dev", "src/a.ts")).toBe("D:\\Dev\\src\\a.ts");
    expect(joinPath("C:\\", "Users")).toBe("C:\\Users");
    expect(joinPath("D:\\Dev", "")).toBe("D:\\Dev");
  });

  it("splits paths and lists the folders above", () => {
    expect(splitPath("a/b/c.ts")).toEqual({ dir: "a/b", name: "c.ts" });
    expect(splitPath("c.ts")).toEqual({ dir: "", name: "c.ts" });
    expect(ancestors("a/b/c")).toEqual(["", "a", "a/b"]);
    expect(ancestors("a")).toEqual([""]);
    expect(ancestors("")).toEqual([]);
  });
});

describe("file tree", () => {
  const root = { "": true } as const;

  it("shows open folders under the root with notes for empty and unreadable ones", () => {
    expect(shape(flattenTree("w", {}, folders))).toEqual([""]);
    expect(shape(flattenTree("w", root, folders))).toEqual(["", "  src", "  empty", "  a.ts"]);
    const failure = { code: null, message: "denied" };
    const rows = flattenTree("w", { ...root, src: true, "src/lib": true, empty: true }, { ...folders, "src/lib": { entries: null, loading: false, failure } });
    expect(shape(rows)).toEqual(["", "  src", "    src/lib", "      failure", "    src/b.ts", "  empty", "    empty", "  a.ts"]);
  });

  it("marks a folder that is still loading", () => {
    expect(flattenTree("w", root, {})).toMatchObject([{ path: "", name: "w", open: true, loading: true }]);
    expect(flattenTree("w", { ...root, src: true, "src/lib": true }, folders)[2]).toMatchObject({ path: "src/lib", open: true, loading: true });
  });

  it("skips folders under a closed one and forgets removed ones", () => {
    const open = { ...root, src: true, "src/lib": true, "old/deep": true } as const;
    expect(shownFolders(open)).toEqual(["", "src", "src/lib"]);
    expect(shownFolders(open, "src")).toEqual(["src", "src/lib"]);
    expect(shownFolders({ src: true })).toEqual([]);
    expect(Object.keys(pruneOpen(open, "", folders[""]!.entries!))).toEqual(["", "src", "src/lib"]);
    expect(Object.keys(pruneOpen(open, "src", [entry("b.ts")]))).toEqual(["", "src", "old/deep"]);
    expect(pruneOpen(open, "src", folders.src!.entries!)).toBe(open);
  });

  it("follows the arrow keys", () => {
    const rows = flattenTree("w", { ...root, src: true }, folders);
    expect(treeStep(rows, null, "ArrowDown")).toEqual({ move: "" });
    expect(treeStep(rows, "", "ArrowUp")).toBeNull();
    expect(treeStep(rows, "", "ArrowLeft")).toEqual({ toggle: "" });
    expect(treeStep(rows, "src", "ArrowRight")).toEqual({ move: "src/lib" });
    expect(treeStep(rows, "src/lib", "ArrowRight")).toEqual({ toggle: "src/lib" });
    expect(treeStep(rows, "src/b.ts", "ArrowLeft")).toEqual({ move: "src" });
    expect(treeStep(rows, "a.ts", "ArrowLeft")).toEqual({ move: "" });
    expect(treeStep(rows, "src/b.ts", "Enter")).toEqual({ open: "src/b.ts" });
    expect(treeStep(rows, "a.ts", "ArrowDown")).toEqual({ move: "a.ts" });
    expect(treeStep(rows, "a.ts", "Home")).toEqual({ move: "" });
    expect(treeStep(rows, "a.ts", "x")).toBeNull();
  });
});

it("moves between a search field and its entries", () => {
  expect(listStep("ArrowDown", null, 3)).toBe(0);
  expect(listStep("ArrowUp", 0, 3)).toBe("search");
  expect(listStep("ArrowDown", 2, 3)).toBe(2);
  expect(listStep("Home", null, 3)).toBeNull();
  expect(listStep("ArrowDown", null, 0)).toBeNull();
});

it("renders rows around the viewport in steps", () => {
  expect(rowRange(0, 560, 28)).toEqual({ start: 0, end: 40 });
  const { start, end } = rowRange(28_000, 560, 28);
  expect(start).toBeLessThanOrEqual(1000 - 16);
  expect(end).toBeGreaterThanOrEqual(1020 + 16);
  expect(rowRange(28_010, 560, 28)).toEqual({ start, end });
});
