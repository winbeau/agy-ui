import { expect, it, vi } from "vitest";
import type { Project, SwarmSummary, ThreadSummary } from "~/api/types";
import type { GroupInput, RowInput, SidebarRow } from "./sidebarModel";

vi.mock("~/api/client", () => ({ client: () => ({ request: vi.fn() }), connection: vi.fn(), isMock: false }));
vi.hoisted(() => {
  const storage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  const listen = () => undefined;
  Object.assign(globalThis, {
    window: globalThis,
    addEventListener: listen,
    matchMedia: () => ({ matches: false, addEventListener: listen }),
    localStorage: storage,
    sessionStorage: storage,
    location: { search: "", pathname: "/", hash: "", protocol: "http:", hostname: "localhost" },
    history: { state: null, replaceState: listen },
    document: { addEventListener: listen, documentElement: { dataset: {}, classList: { toggle: listen }, style: {} } },
  });
});

const { archivableCount, buildRows, groupThreads, limitRows, moreStep, rowClock, rowHeight, rowOffsets, rowRange } = await import("./sidebarModel");

const NOW = Date.UTC(2026, 11, 26);
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;

function thread(id: string, patch: Partial<ThreadSummary> = {}): ThreadSummary {
  return {
    id,
    agentId: "antigravity",
    nativeId: id,
    title: id,
    preview: null,
    cwd: "/w/app",
    createdAt: null,
    updatedAt: NOW - MINUTE,
    source: "cli",
    origin: null,
    status: "idle",
    live: false,
    resumable: true,
    parent: null,
    childCount: 0,
    model: null,
    archived: false,
    pinned: false,
    internal: false,
    unseenFailureId: null,
    openQuestion: false,
    ...patch,
  };
}

function project(path: string, patch: Partial<Project> = {}): Project {
  return {
    path,
    name: path.split("/").at(-1)!,
    exists: true,
    pinned: false,
    hidden: false,
    added: false,
    threadCount: 9,
    lastActivityAt: NOW - MINUTE,
    rootThreadCount: 9,
    lastRootActivityAt: NOW - MINUTE,
    ...patch,
  };
}

const swarm = (sessionId: string) => ({ sessionId, title: sessionId, updatedAt: NOW, activeCount: 1 }) as SwarmSummary;
const many = (count: number, patch: Partial<ThreadSummary> = {}) =>
  Array.from({ length: count }, (_, index) => thread(`t${index}`, { updatedAt: NOW - index * MINUTE, ...patch }));

type Case = { threads: ThreadSummary[] } & Partial<Omit<GroupInput, "threads"> & Omit<RowInput, "groups">>;

function rowsOf({ threads, ...patch }: Case): SidebarRow[] {
  const shared = {
    filters: { agentIds: [], sources: [], showArchived: false, showHidden: false, showInternal: false },
    scope: "all" as const,
    unread: {},
    activeId: null,
    ...patch,
  };
  const groups = groupThreads({
    threads: Object.fromEntries(threads.map((entry) => [entry.id, entry])),
    projects: [project("/w/app")],
    worktrees: {},
    app: null,
    activityDays: 14,
    now: NOW,
    activeCwd: null,
    otherName: "Other folders",
    ...shared,
  });
  return buildRows({
    groups,
    swarms: [],
    swarmError: null,
    activeSwarm: null,
    order: "projects",
    projectExpanded: {},
    groupsOpen: {},
    extra: {},
    childrenOpen: {},
    childrenLoading: {},
    childrenOf: new Map(),
    activeParentId: null,
    threadsLoaded: true,
    hasOlder: false,
    quickChatsName: "Quick chats",
    ...shared,
  });
}

/** One word per row, enough to read the order of a list. */
const outline = (rows: SidebarRow[]) =>
  rows.map((row) => {
    if (row.kind === "heading") return `# ${row.heading}`;
    if (row.kind === "project") return `${row.collapsed ? "+" : "-"} ${row.project.name}`;
    if (row.kind === "thread") return row.thread.id;
    if (row.kind === "more") return `more ${row.step}`;
    if (row.kind === "swarm") return `swarm ${row.swarm.sessionId}`;
    return row.kind === "empty" ? row.text : row.kind;
  });

it("shows six conversations of a project, then five more per click, then offers to fold them", () => {
  const threads = many(13);
  const ids = threads.map(({ id }) => id);
  expect(outline(rowsOf({ threads }))).toEqual(["# projects", "- app", ...ids.slice(0, 6), "more 5"]);
  expect(outline(rowsOf({ threads, extra: { "/w/app": 5 } }))).toEqual(["# projects", "- app", ...ids.slice(0, 11), "more 2"]);
  expect(outline(rowsOf({ threads, extra: { "/w/app": 10 } }))).toEqual(["# projects", "- app", ...ids, "more 0"]);
  expect(outline(rowsOf({ threads: threads.slice(0, 6), extra: { "/w/app": 5 } })).at(-1)).toBe("t5");
});

it("keeps busy, unread and open conversations in sight below the limit", () => {
  const threads = many(12);
  threads[8] = { ...threads[8]!, status: "running" };
  threads[9] = { ...threads[9]!, status: "awaiting_input" };
  const rows = outline(rowsOf({ threads, unread: { t10: true }, activeId: "t11" }));
  expect(rows.slice(2)).toEqual(["t0", "t1", "t2", "t3", "t4", "t5", "t8", "t9", "t10", "t11", "more 2"]);
});

it("opens a project with running work and marks a collapsed one", () => {
  const projects = [project("/w/app"), project("/w/lib")];
  const threads = [thread("idle"), thread("busy", { cwd: "/w/lib", status: "running", updatedAt: NOW - DAY })];
  expect(outline(rowsOf({ threads, projects }))).toEqual(["# projects", "+ app", "- lib", "busy"]);
  const collapsed = rowsOf({ threads, projects, projectExpanded: { "/w/lib": false } }).find((row) => row.key === "p:/w/lib");
  expect(collapsed).toMatchObject({ collapsed: true, status: "running" });
});

it("never lists threads of another program, nor a folder that holds only those", () => {
  const projects = [project("/w/app"), project("/w/foreign"), project("/w/added", { added: true })];
  const foreign = [thread("c1", { agentId: "claude", cwd: "/w/foreign", status: "running" }), thread("c2", { agentId: "codex", cwd: "/w/added" })];
  const rows = outline(rowsOf({ threads: [thread("own"), ...foreign], projects, unread: { c2: true }, projectExpanded: { "/w/added": false } }));
  expect(rows).toEqual(["# projects", "- app", "own", "+ added"]);
});

it("lets work that needs the user through filters, archives and hidden projects", () => {
  const projects = [project("/w/app"), project("/w/secret", { hidden: true })];
  const threads = [
    thread("filtered"),
    thread("busy", { status: "running", archived: true }),
    thread("asks", { cwd: "/w/secret", status: "awaiting_input" }),
  ];
  const filters = { agentIds: [], sources: ["exec" as const], showArchived: false, showHidden: false, showInternal: false };
  expect(outline(rowsOf({ threads, projects, filters })).sort()).toEqual(["# projects", "- app", "- secret", "asks", "busy"]);
});

it("puts folders without a project in the main list only while something happens there", () => {
  const stray = thread("stray", { cwd: "/elsewhere" });
  expect(outline(rowsOf({ threads: [thread("own"), stray] }))).toEqual(["# projects", "- app", "own", "# missing"]);
  const rows = outline(rowsOf({ threads: [thread("own"), { ...stray, status: "running" }] }));
  expect(rows).toEqual(["# projects", "+ app", "- Other folders", "stray"]);
});

it("lists pinned, quick and archived conversations in their own sections", () => {
  const app = { homeDir: "/home/me", quickChatDirs: ["/quick"] };
  const threads = [thread("pin", { pinned: true }), thread("chat", { cwd: "/quick/1" }), thread("old", { archived: true })];
  const rows = rowsOf({ threads, app, groupsOpen: { archived: true } });
  expect(outline(rows)).toEqual(["# pinned", "pin", "# projects", "- app", "pin", "# quick", "chat", "# archived", "old"]);
  expect(rows[1]).toMatchObject({ context: "app" });
  expect(outline(rowsOf({ threads, app, order: "quickChats" })).slice(2, 5)).toEqual(["# quick", "chat", "# projects"]);
});

it("shows four swarms and the open one, or why they could not be read", () => {
  const swarms = ["a", "b", "c", "d", "e", "f"].map(swarm);
  const listed = outline(rowsOf({ threads: [], swarms, activeSwarm: "f" }));
  expect(listed.slice(0, 7)).toEqual(["# swarms", "swarm a", "swarm b", "swarm c", "swarm d", "swarm f", "more 1"]);
  expect(outline(rowsOf({ threads: [], swarms, groupsOpen: { swarms: false } })).slice(0, 2)).toEqual(["# swarms", "# projects"]);
  expect(outline(rowsOf({ threads: [], swarmError: "no reply" })).slice(0, 2)).toEqual(["# swarms", "swarmError"]);
});

it("folds any section and says on its heading what goes on inside", () => {
  const threads = [thread("pin", { pinned: true, cwd: "/w/lib" }), thread("busy", { status: "running" }), thread("news")];
  const rows = rowsOf({ threads, projects: [project("/w/app"), project("/w/lib")], unread: { news: true }, groupsOpen: { projects: false, pinned: false } });
  expect(rows).toMatchObject([
    { heading: "pinned", open: false, status: null },
    { heading: "projects", open: false, status: "running" },
  ]);
});

it("lists linked sessions under an open conversation", () => {
  const parent = thread("parent", { childCount: 1 });
  const child = thread("child", { parent: { threadId: "parent" } as ThreadSummary["parent"] });
  const open = { threads: [parent, child], childrenOpen: { parent: true } };
  expect(outline(rowsOf(open)).slice(2)).toEqual(["parent", "drawer.noChildren"]);
  expect(rowsOf({ ...open, childrenOf: new Map([["parent", [child]]]) }).at(-1)).toMatchObject({ kind: "thread", parentId: "parent" });
});

it("gives every row an exact offset and renders only those in view", () => {
  const rows = rowsOf({ threads: many(3), projects: [project("/w/app"), project("/w/lib", { pinned: true })] });
  const offsets = rowOffsets(rows);
  expect(rows.map(rowHeight).reduce((sum, height) => sum + height, 0)).toBe(offsets.at(-1));
  expect(rows.filter((row) => row.kind === "project").map(rowHeight)).toEqual([32, 36]);
  expect(rowRange([0, 32, 64, 96], 40, 70)).toEqual([1, 3]);
  expect(rowRange([0, 32, 64, 96], -500, 900)).toEqual([0, 3]);
  expect(rowRange([0, 32], 500, 900)).toEqual([1, 1]);
  expect(rowRange([0], 0, 900)).toEqual([0, 0]);
});

it("moves a row's clock only when its age can read differently", () => {
  expect(rowClock(NOW, NOW - 5_000)).toBe(NOW);
  expect(rowClock(NOW - 10 * MINUTE, NOW + 20_000)).toBe(NOW);
  expect(rowClock(NOW - 3 * DAY, NOW + 30 * MINUTE)).toBe(NOW);
  expect(rowClock(NOW - 90 * DAY, NOW)).toBe(rowClock(NOW - 90 * DAY, NOW + 9 * DAY));
});

it("counts what the next click shows", () => {
  expect(moreStep(6, 6, 6, 0)).toBeNull();
  expect(moreStep(9, 6, 6, 0)).toBe(3);
  expect(moreStep(9, 9, 6, 5)).toBe(0);
  expect(limitRows([1, 2, 3, 4, 5], 2, (value) => value === 4)).toEqual([1, 2, 4]);
});

it("counts only the idle threads an archive would put away", () => {
  const threads = [thread("a"), thread("b", { live: true }), thread("c", { pinned: true }), thread("d", { cwd: "/w/other" }), thread("e", { status: "running" }), thread("f", { status: "error" })];
  expect(archivableCount(Object.fromEntries(threads.map((entry) => [entry.id, entry])), "/w/app/")).toBe(2);
});
