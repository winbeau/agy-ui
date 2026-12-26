import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { buildSwarms, type MockSwarm, summaryOf } from "~/mock/swarm";

vi.mock("~/api/client", () => ({ client: () => ({ request: vi.fn() }), connection: () => ({}), isMock: false }));
vi.mock("~/components/chat/highlight", () => ({ useHighlighter: () => null }));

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
      createElement: () => ({ getContext: () => null }),
      documentElement: { dataset: {}, classList: { toggle: listen }, style: { setProperty: listen, removeProperty: listen } },
    },
  });
});

const { useStore } = await import("~/state/store");
const { useSwarms } = await import("~/state/swarm");
const { SwarmPanel } = await import("../SwarmPanel");
const { viewOf } = await import("./viewMemory");

const [live, finished] = buildSwarms() as [MockSwarm, MockSwarm];
const threadOf = ({ board }: MockSwarm) => `antigravity:${board.sessionId}`;

/** A static render reads the initial state of a store. */
function render(threadId: string, state: Partial<ReturnType<typeof useSwarms.getState>> = {}) {
  const boards = { [live.board.sessionId]: live.board, [finished.board.sessionId]: finished.board };
  Object.assign(useSwarms.getInitialState(), { list: [summaryOf(live), summaryOf(finished)], listError: null, boards, boardErrors: {}, memberOf: {}, ...state });
  Object.assign(useStore.getInitialState(), { threads: {}, connection: "open" });
  return renderToStaticMarkup(<SwarmPanel threadId={threadId} />);
}

beforeEach(() => {
  for (const { board } of [live, finished]) viewOf(board.sessionId).tab = "overview";
});

/** What a reader sees, tag by tag. */
const words = (html: string) => html.replace(/<title>[^<]*<\/title>/g, "").split(/<[^>]*>/).map((text) => text.trim()).filter(Boolean);

it("shows the swarm in the order of the app: goal, running, progress, threads, team", () => {
  const seen = words(render(threadOf(live)));
  const order = ["Live", "Goal", "A side panel that follows the swarm", "Running", "In review", "3 of 9", "1 needs you", "2 stuck", "1 in review", "7 threads open", "Threads", "Needs you", "@coordinator looks stuck", "Panel frame (tabs, resize, maximize)", "Other", "@a11y-audit hit an error", "Swarm board", "Handbook", "Groundwork", "The team"];
  let from = 0;
  for (const text of order) {
    const at = seen.indexOf(text, from);
    expect(at, text).toBeGreaterThanOrEqual(from);
    from = at + 1;
  }
  expect(seen).toContain("Stuck: no recent progress");
  expect(seen).toContain("Error: the screen reader did not start (exit code 1)");
});

it("shows a swarm that ended as it was recorded, without motion", () => {
  const html = render(threadOf(finished));
  expect(html).toContain("Last activity");
  expect(html).toContain("No activity for 3w");
  expect(html).not.toMatch(/animate-(?:spin|ping)|live-tool-shine/);
  expect(words(html)).toContain("Announcement");
  expect(render(threadOf(live))).toMatch(/animate-spin/);
});

it("draws the newest messages first, with their recipients, mentions and references", () => {
  viewOf(live.board.sessionId).tab = "board";
  const html = render(threadOf(live));
  expect(html).toContain("The German text is long");
  expect(html).not.toContain('data-seq="1"');
  expect(html).toContain('class="chat-mention');
  expect(html).toMatch(/<a href="#26"[^>]*>#26<\/a>/);
  viewOf(finished.board.sessionId).tab = "board";
  expect(render(threadOf(finished))).toContain('role="separator"');
});

it("offers earlier messages only while some are missing", () => {
  viewOf(finished.board.sessionId).tab = "board";
  expect(render(threadOf(finished))).not.toContain("Load earlier messages");
  const part = { ...finished.board, messages: finished.board.messages.slice(-200) };
  expect(render(threadOf(finished), { boards: { [part.sessionId]: part } })).toContain("Load earlier messages");
});

it("lists members by who needs attention, and marks the one on screen", () => {
  viewOf(live.board.sessionId).tab = "members";
  const html = render(threadOf(live));
  const names = words(html).filter((text) => text.startsWith("@") && !text.includes(" "));
  expect(names).toEqual(["@coordinator", "@a11y-audit", "@panel-shell", "@board-view", "@copy-i18n", "@core-reader", "@theme-pass", "@docs-writer"]);
  expect(html).toContain("This conversation");
  expect(html).not.toContain("Open the conversation of coordinator");
  expect(html).toContain("Open the conversation of board-view");
  expect(words(html)).toEqual(expect.arrayContaining(["Standing by", "Retired", "Error", "Stuck", "Working"]));
});

it("draws the hive and the mentions", () => {
  viewOf(live.board.sessionId).tab = "graph";
  const hive = render(threadOf(live));
  expect(words(hive)).toEqual(expect.arrayContaining(["Coordinator", "Needs you", "0/2", "1/2", "2/2", "Tasks done", "Waiting on"]));
  expect(hive).toContain("swarm-waits-on)");
  expect(hive).not.toMatch(/NaN|undefined/);
  viewOf(live.board.sessionId).graph = "mentions";
  const mentions = render(threadOf(live));
  expect(mentions).toContain("swarm-mentions)");
  expect(mentions).not.toMatch(/NaN|undefined/);
});

it("keeps the board on screen when a read fails", () => {
  const boardErrors = { [live.board.sessionId]: "Permission denied" };
  const html = render(threadOf(live), { boardErrors });
  expect(html).toContain("Permission denied");
  expect(html).toContain("A side panel that follows the swarm");
  const empty = render(threadOf(live), { boardErrors, boards: {} });
  expect(empty).toContain("Retry");
  expect(empty).not.toContain('aria-label="Loading…"');
});

it("lists recent swarms where the conversation has none", () => {
  const html = render("antigravity:no-swarm-here");
  expect(html).toContain("No swarm in this conversation");
  expect(html).toContain("Search for the field notes");
  expect(render("antigravity:no-swarm-here", { list: [] })).toContain('aria-label="Loading…"');
});
