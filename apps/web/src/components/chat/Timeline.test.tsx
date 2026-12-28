import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { Item, ItemOf } from "~/api/types";

const api = { request: vi.fn() };
vi.mock("~/api/client", () => ({ client: () => api, connection: () => api, isMock: false }));
vi.mock("./highlight", () => ({ useHighlighter: () => null }));
vi.mock("./Composer", () => ({ focusComposer: () => undefined }));

vi.hoisted(() => {
  const storage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  const listen = () => undefined;
  Object.assign(globalThis, {
    window: globalThis,
    addEventListener: listen,
    matchMedia: () => ({ matches: false, addEventListener: listen }),
    localStorage: storage,
    sessionStorage: storage,
    location: { search: "?lang=en", pathname: "/", hash: "", protocol: "http:", hostname: "localhost" },
    history: { state: null, replaceState: listen },
    document: {
      addEventListener: listen,
      querySelector: () => null,
      documentElement: { dataset: {}, classList: { toggle: listen }, style: { setProperty: listen, removeProperty: listen } },
    },
  });
});

const { useStore } = await import("~/state/store");
const { Timeline } = await import("./Timeline");

let ordinal = 0;
const base = (seconds: number | null) => ({ id: `i${++ordinal}`, ordinal, ts: seconds === null ? null : 1_000_000 + seconds * 1000, turnId: "turn" });
const user = (seconds: number): Item => ({ ...base(seconds), type: "user_message", content: [{ type: "text", text: "Do it" }] });
const answer = (seconds: number, text = "All done."): Item => ({ ...base(seconds), type: "agent_message", text, streaming: false });
const thought = (seconds: number): Item => ({ ...base(seconds), type: "reasoning", text: "Hmm, secret plan", streaming: false });
const end = (seconds: number): Item => ({ ...base(seconds), type: "turn_end", stopReason: "end_turn", usage: null, durationMs: 40_000 });
const call = (seconds: number | null, patch: Partial<ItemOf<"tool_call">>): Item =>
  ({
    ...base(seconds), type: "tool_call", callId: "c", kind: "execute", name: null, title: "pnpm test", status: "completed",
    input: null, output: null, content: [], locations: [], childThreadIds: [], ...patch,
  }) as Item;
const edit = (seconds: number | null, lines: number, patch: Partial<ItemOf<"tool_call">> = {}) =>
  call(seconds, { kind: "edit", title: "Edit a.ts", content: [{ type: "diff", path: "/w/a.ts", oldText: null, newText: Array(lines).fill("changed_line").join("\n"), unified: null }], ...patch });

function render(items: Item[], status = "idle", compactingSince?: number) {
  const summary = { id: "t", agentId: "agy", status, cwd: "/w", title: "T", live: status !== "idle" };
  useStore.setState({ threads: { t: summary }, open: { t: { summary, items, options: [], queue: [], hasMore: false, usage: { lastTurn: null, total: null, rateLimits: [], compactingSince } } } } as never);
  // A static render reads the store's initial state.
  Object.assign(useStore.getInitialState(), useStore.getState());
  const html = renderToStaticMarkup(<Timeline threadId="t" />);
  return { html, text: html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|") };
}

it("folds finished work into how long it took and nothing else", () => {
  const { text } = render([
    user(0), thought(1), call(5, { kind: "read", title: "Read a.ts" }), edit(9, 2), call(12, { status: "failed" }), answer(39), end(40),
  ]);
  expect(text).toContain("|Worked for 38s|All done.|");
  expect(text).not.toContain("xplored");
  expect(text).not.toContain("secret plan");
});

it("says what was done when the times cannot tell how long it took", () => {
  const { html, text } = render([user(0), call(null, { kind: "read", title: "Read a.ts" }), call(5, { status: "failed" }), answer(9), end(10)]);
  expect(text).not.toContain("Worked");
  expect(text).toContain("|Explored|, |ran command|");
  expect(html).toContain('text-error-foreground">ran command<');
});

it("keeps a lone step readable: thinking by its length, a call without times by its title", () => {
  expect(render([user(0), thought(1), answer(13), end(14)]).text).toContain("|Thought for 12s|");
  expect(render([user(0), call(null, {}), answer(9), end(10)]).text).toContain("|Ran pnpm test|");
  expect(render([user(0), call(4, {}), answer(9), end(10)]).text).toContain("|Worked for 5s|");
});

it("names the running step and lists the steps so far under it", () => {
  const running = { status: "in_progress" as const };
  const { html, text } = render([user(0), edit(1, 3, { title: "Created a.ts" }), call(2, running)], "running");
  expect(html).toMatch(/live-tool-shine">Running pnpm test</);
  expect(text).toMatch(/\|Running pnpm test\|\d+[smh][^|]*\|Created \|ts\|a\.ts\|\+3\| \|−0\|Running pnpm test\|/);
  expect(html.match(/live-tool-shine/g)).toHaveLength(1);
  expect(render([user(0), call(1, {})], "running").text).toMatch(/\|Working\|\d+[smh][^|]*\|Ran pnpm test\|/);
  expect(render([user(0)], "running").text).toMatch(/\|Working\|\d+[smh]/);
});

it("opens a step on what it was about, not on its raw data", () => {
  const step = (patch: Partial<ItemOf<"tool_call">>) => call(1, { kind: "other", content: [], input: null, output: null, ...patch });
  const rows = (patch: Partial<ItemOf<"tool_call">>) => render([user(0), step(patch)], "running").html;
  // Only the name is known so far.
  expect(rows({ name: "read_board", title: "Run read_board" })).toContain("Read board");
  const opens = (html: string) => html.split("aria-controls=").length === 3;
  expect(opens(rows({ name: "read_board", title: "Run read_board" }))).toBe(false);
  // The title says everything the input does.
  expect(opens(rows({ name: "swarm_wait", title: "Waiting for board messages after #4", input: { since: 4 } }))).toBe(false);
  expect(opens(rows({ name: "post_message", title: "Posted #9 to board", content: [{ type: "markdown", text: "**Hi**" }] }))).toBe(true);
  expect(rows({ kind: "execute", title: "Canceled read the log" })).toContain("Canceled read the log");
  // agy keeps only the size of old edits.
  const old = rows({ kind: "edit", title: "Edited a.ts", locations: [{ path: "/w/a.ts", line: null }], content: [{ type: "text", text: "+10 -9" }] });
  expect(old).toContain("+10");
  expect(old).toContain("−9");
});

it("says that the context is being compacted, below the work so far", () => {
  const since = Date.now() - 21_000;
  const { html, text } = render([user(0), call(1, {}), call(9, { title: "pnpm build" })], "running", since);
  expect(text).toMatch(/\|Ran commands\|Compacting context\|2\ds\|$/);
  expect(html.match(/live-tool-shine/g)).toHaveLength(1);
  expect(render([user(0)], "running", since).text).not.toContain("|Working|");
  // A subagent runs in the process of its parent, so its own state says nothing.
  expect(render([user(0), call(1, {})], "idle", since).text).toContain("|Compacting context|");
});

it("shows a finished compaction as a divider that is never folded", () => {
  const compaction = (patch: Partial<ItemOf<"compaction">>): Item => ({ ...base(null), type: "compaction", status: "completed", summary: null, ...patch });
  const done = render([user(0), call(1, {}), compaction({ summary: "Where things stand" }), call(20, {}), answer(39), end(40)]);
  expect(done.text).toMatch(/\|Ran pnpm test\|Context compacted\|[^|]+\|All done\.\|/);
  expect(done.html).toMatch(/<button[^>]*aria-expanded="false"[^>]*>Context compacted/);
  expect(done.text).not.toContain("Where things stand");
  expect(render([user(0), compaction({}), answer(9), end(10)]).html).not.toMatch(/<button[^>]*>Context compacted/);
  expect(render([user(0), compaction({ status: "failed" }), answer(9), end(10)]).text).toContain("|Context wasn&#x27;t compacted|");
});

it("lets reports without any work stand alone", () => {
  const report = (text: string): Item => ({ ...base(5), type: "notice", level: "info", text, detail: null });
  const { text } = render([user(0), answer(2), report("45m timer: Timer has expired"), report("Watcher finished")]);
  expect(text).toContain("|45m timer: Timer has expired|Watcher finished|");
  expect(text).not.toContain("Worked");
});

it("keeps what the timeline measures rows by", () => {
  const items = [user(0), call(1, {}), call(2, {}), answer(9), end(10)];
  const { html } = render(items);
  expect(html).toContain(`data-group-items="${items[1]!.id}\n${items[2]!.id}"`);
  expect(html).toContain(`data-row-id="group:${items[1]!.id}"`);
  expect(html).toContain('data-work-group="done"');
  expect(html).toContain(`data-item-id="${items[3]!.id}"`);
});

it("says that a notice is an error once, and shows its id on a second line", () => {
  const notice = (text: string): Item => ({ ...base(5), type: "notice", level: "error", text, detail: null });
  expect(render([user(0), notice("Error reaching the model\nError ID: 42"), answer(9)]).text).toContain("|Error reaching the model|Error ID: 42|");
  expect(render([user(0), notice("Your credits are used up."), answer(9)]).text).toContain("|Error Your credits are used up.|");
});

it("offers the swarm panel in place of the CLI's hint", () => {
  const hint = "Run /swarm board (default shortcut alt+s) to open the live board.";
  const { text } = render([user(0), answer(2, `Started.\n\n${hint}`), end(3)]);
  expect(text).toContain("|Open the swarm panel|");
  expect(text).not.toContain("live board");
});
