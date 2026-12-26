import { beforeEach, expect, it, vi } from "vitest";
import { RpcFailure } from "~/api/protocol";

const request = vi.hoisted(() => vi.fn());
vi.mock("~/api/client", () => ({ client: () => ({ request }) }));

const { loadFolder, refreshTree, revealFolder, toggleFolder, useFileTrees } = await import("./treeStore");

const CWD = "/w";
const tree = () => useFileTrees.getState().trees[CWD]!;
const names = (path: string) => tree().folders[path]?.entries?.map((entry) => entry.name);
let disk: Record<string, string[]>;

beforeEach(() => {
  useFileTrees.setState({ trees: {} });
  disk = { "/w": ["src/", ".git/", "a.ts"], "/w/src": ["lib/"], "/w/src/lib": ["b.ts"] };
  request.mockReset().mockImplementation(async (_: string, { path }: { path: string }) => {
    if (!disk[path]) throw new RpcFailure("unauthorized", "outside");
    return { entries: disk[path].map((name) => ({ name: name.replace("/", ""), path: "", isDir: name.endsWith("/") })) };
  });
});

it("loads folders as they open and leaves .git out", async () => {
  await loadFolder(CWD, "");
  expect(names("")).toEqual(["src", "a.ts"]);
  expect(request).toHaveBeenCalledTimes(1);
  toggleFolder(CWD, "src");
  await vi.waitFor(() => expect(names("src")).toEqual(["lib"]));
  toggleFolder(CWD, "src");
  expect(tree().open).toEqual({ "": true });
});

it("keeps the listing when nothing changed and reports a failed read", async () => {
  await loadFolder(CWD, "");
  const before = tree().folders[""]!.entries;
  await loadFolder(CWD, "");
  expect(tree().folders[""]!.entries).toBe(before);
  await loadFolder(CWD, "nowhere");
  expect(tree().folders.nowhere).toMatchObject({ entries: null, loading: false, failure: { code: "unauthorized", message: "outside" } });
});

it("ignores an answer that a later request overtook", async () => {
  const answers: ((names: string[]) => void)[] = [];
  request.mockImplementation(() => new Promise((resolve) => answers.push((list) => resolve({ entries: list.map((name) => ({ name, path: "", isDir: false })) }))));
  const first = loadFolder(CWD, "");
  const second = loadFolder(CWD, "");
  answers[1]!(["new"]);
  await second;
  answers[0]!(["old"]);
  await first;
  expect(names("")).toEqual(["new"]);
});

it("reveals a nested folder, and a refresh forgets folders that are gone", async () => {
  revealFolder(CWD, "src/lib");
  expect(tree()).toMatchObject({ open: { "": true, src: true, "src/lib": true }, reveal: "src/lib" });
  await vi.waitFor(() => expect(names("src/lib")).toEqual(["b.ts"]));
  disk["/w"] = ["a.ts"];
  refreshTree(CWD);
  await vi.waitFor(() => expect(tree().open).toEqual({ "": true }));
});
