import { describe, expect, it } from "vitest";
import type { Item, ItemOf } from "~/api/types";
import type { Translate } from "~/i18n";
import { de } from "~/i18n/de";
import { en } from "~/i18n/en";
import { promptFolder, splitRuns, splitSwarmHint, stepText, summarize } from "./workSteps";

type Call = ItemOf<"tool_call">;
let ordinal = 0;
const base = () => ({ id: `i${++ordinal}`, ordinal, ts: null, turnId: null });
const call = (patch: Partial<Call>): Call =>
  ({
    ...base(), type: "tool_call", callId: "c", kind: "execute", name: null, title: "pnpm test", status: "completed",
    input: null, output: null, content: [], locations: [], childThreadIds: [], ...patch,
  }) as Call;
const thought = (): Item => ({ ...base(), type: "reasoning", text: "x", streaming: false });
const note = (): Item => ({ ...base(), type: "agent_message", text: "Now the tests", streaming: false });
const edit = (path: string, patch: Partial<Call> = {}) =>
  call({ kind: "edit", title: "edit_file a", content: [{ type: "diff", path, oldText: "a", newText: "b", unified: null }], ...patch });
const inEnglish: Translate = (key) => en[key];

describe("summarize", () => {
  const words = (items: Item[], t = inEnglish, locale = "en") => summarize(items, t, locale).map((word) => word.text).join(", ");

  it("names each kind of work once, in a fixed order", () => {
    expect(words([thought(), call({}), call({ kind: "read" }), call({})])).toBe("Explored, ran commands");
    expect(words([edit("a.py"), call({})])).toBe("Ran command, edited file");
    expect(words([call({ kind: "mcp" }), call({ kind: "search", name: "search_web" })])).toBe("Used tools, searched the web");
    expect(words([thought()])).toBe("");
  });

  it("counts files, not edits", () => {
    expect(words([edit("a.py"), edit("a.py")])).toBe("Edited file");
    expect(words([edit("a.py"), edit("b.py")])).toBe("Edited files");
  });

  it("keeps German capitals and marks the kind that failed", () => {
    expect(words([call({}), edit("a.py")], (key) => de[key], "de").split(", ")[1]).toBe(de["step.editedFile"]);
    expect(summarize([call({ kind: "read" }), call({ status: "failed" })], inEnglish, "en").map((word) => word.failed)).toEqual([false, true]);
  });
});

it("splits work at messages and shows a lone step or thought as itself", () => {
  const parts = splitRuns([thought(), call({}), note(), call({}), note(), thought(), thought()]);
  expect(parts.map((part) => (part.kind === "run" ? part.items.length : part.item.type))).toEqual([
    2, "agent_message", "tool_call", "agent_message", "reasoning", "reasoning",
  ]);
});

describe("stepText", () => {
  it("puts one verb before a command, however its title was recorded", () => {
    for (const title of ["Ran run hello.py", "run hello.py", "Running run hello.py"]) {
      expect(stepText(call({ title }), false)).toEqual({ key: "step.ran", name: "run hello.py" });
    }
    expect(stepText(call({ title: '/bin/zsh -lc "ls"\n' }), true)).toEqual({ key: "step.running", name: "ls" });
  });

  it("tells created, edited and deleted files apart", () => {
    const written = (title: string, patch: Partial<Call> = {}) => stepText(edit("/w/src/hello.py", { title, ...patch }), false);
    expect(written("Created hello.py")).toMatchObject({ key: "step.created", name: "hello.py", path: "/w/src/hello.py" });
    expect(written("write_file hello.py", { content: [{ type: "diff", path: "hello.py", oldText: null, newText: "x", unified: null }] }).key).toBe("step.created");
    expect(written("x", { content: [{ type: "diff", path: "hello.py", oldText: null, newText: null, unified: "@@ -3 +3 @@\n-a\n+b" }] }).key).toBe("step.edited");
    expect(written("Remove it", { kind: "delete" }).key).toBe("step.deleted");
    expect(stepText(call({ kind: "edit", title: "Changed a notebook" }), false)).toEqual({ key: null, name: "Changed a notebook" });
  });

  it("leaves a tool's own words alone", () => {
    expect(stepText(call({ kind: "other", title: "Timed 45m" }), false)).toEqual({ key: null, name: "Timed 45m" });
    expect(stepText(call({ kind: "read", title: "Listed src" }), false)).toEqual({ key: null, name: "Listed src" });
    expect(stepText(call({ kind: "search", name: "grep_search", title: "grep_search" }), false)).toEqual({ key: null, name: "grep_search" });
    expect(stepText(call({ kind: "search", title: "Searched for TODO" }), false)).toEqual({ key: "step.searched", name: "TODO" });
  });
});

it("shortens the folder of a command like a prompt", () => {
  expect(promptFolder("/Users/me/.gemini/antigravity/scratch", "/Users/me")).toBe("~/…/scratch");
  expect(promptFolder("/Users/me/app/", "/Users/me")).toBe("~/app");
  expect(promptFolder("/Users/me", "/Users/me")).toBe("~");
  expect(promptFolder("/srv/a/b/c", "/Users/me")).toBe("/…/c");
  expect(promptFolder(null, "/Users/me")).toBe("");
});

it("takes only the CLI's own sentence, on its own line, at the end", () => {
  const hint = "Run /swarm board (default shortcut alt+s) to open the live board.";
  expect(splitSwarmHint(`The swarm is running.\n\n${hint}\n`)).toEqual({ text: "The swarm is running.", hint: true });
  expect(splitSwarmHint(hint)).toEqual({ text: "", hint: true });
  for (const text of [`${hint}\n\nMore`, `You can: ${hint}`, hint.slice(0, -1), hint.replace("alt+s", "alt+b")]) {
    expect(splitSwarmHint(text)).toEqual({ text, hint: false });
  }
});
