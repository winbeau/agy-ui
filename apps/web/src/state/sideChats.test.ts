import { beforeEach, expect, it, vi } from "vitest";
import type { ServerEvent, SideAnswer } from "~/api/types";

let deliver: (event: ServerEvent) => void = () => undefined;
const request = vi.fn();
const api = {
  request,
  start: () => undefined,
  status: () => "open",
  onStatus: () => () => undefined,
  onEvent: (listener: typeof deliver) => {
    deliver = listener;
    return () => undefined;
  },
};
vi.mock("~/api/client", () => ({ client: () => api, connection: () => api, isMock: false }));

vi.hoisted(() => {
  const storage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  const listen = () => undefined;
  Object.assign(globalThis, {
    window: globalThis,
    addEventListener: listen,
    matchMedia: () => ({ matches: false, addEventListener: listen }),
    requestAnimationFrame: listen,
    localStorage: storage,
    sessionStorage: storage,
    location: { search: "", pathname: "/", hash: "", protocol: "http:", hostname: "localhost" },
    history: { state: null, replaceState: listen },
    document: {
      addEventListener: listen,
      querySelector: () => null,
      documentElement: { dataset: {}, classList: { toggle: listen }, style: { setProperty: listen, removeProperty: listen } },
    },
  });
});

const { actions, startSync, useStore } = await import("./store");
const { sideChatList } = await import("~/lib/sideChats");
const { RpcFailure } = await import("~/api/protocol");

const old: SideAnswer = { id: "old", ts: 1, question: "Why?", answer: "Because" };
const list = () => sideChatList(useStore.getState().open.thread!.sideAnswers, useStore.getState().sideQuestions.thread ?? []);
const tabs = () => useStore.getState().panels.thread?.tabs ?? [];
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

startSync();
beforeEach(() => {
  request.mockReset();
  request.mockResolvedValue({});
  useStore.setState({ route: { view: "thread", threadId: "thread" }, open: { thread: { sideAnswers: [old], seq: 0 } }, sideQuestions: {}, panels: {}, rightDrawer: null, drafts: {} } as never);
});

it("opens a stored side chat again and goes on in it", async () => {
  actions.openSideChat("thread", "old");
  expect(useStore.getState().rightDrawer).toEqual({ kind: "side", id: "old" });
  actions.openSideChat("thread", "old");
  expect(tabs()).toHaveLength(1);

  request.mockResolvedValue({ id: "next", ts: 5, chat: "old", question: "And?", answer: "So" });
  actions.askSide("thread", "old", "And?");
  expect(request).toHaveBeenLastCalledWith("threads.sideQuestion", { threadId: "thread", question: "And?", chat: "old" });
  expect(list()).toMatchObject([{ id: "old", count: 2, running: true }]);
  await settle();
  expect(list()).toEqual([{ id: "old", title: "Why?", count: 2, updatedAt: 5, running: false }]);
});

it("keeps a side chat, and the question running in it, when its tab closes", async () => {
  let answer!: (side: SideAnswer) => void;
  request.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  const chat = actions.startSideChat("thread", true);
  actions.askSide("thread", chat, "What now?");
  actions.closePanelTab(`side:${chat}`);
  expect(tabs()).toHaveLength(0);
  expect(request).toHaveBeenCalledTimes(1);
  expect(list()[0]).toMatchObject({ id: chat, title: "What now?", running: true });
  answer({ id: "s", ts: 9, chat, question: "What now?", answer: "This" });
  await settle();
  actions.openSideChat("thread", chat);
  expect(tabs()).toEqual([{ kind: "side", id: chat }]);
  expect(list().map(({ id, running }) => [id, running])).toEqual([[chat, false], ["old", false]]);
});

it("deletes one side chat with its tab", async () => {
  actions.openSideChat("thread", "old");
  actions.deleteSideChat("thread", "old");
  expect(tabs()).toHaveLength(0);
  expect(request).toHaveBeenLastCalledWith("threads.clearSideAnswers", { threadId: "thread", chat: "old" });
  await settle();
  expect(list()).toEqual([]);
});

it("shows a stopped question as stopped", async () => {
  request.mockRejectedValue(new RpcFailure("cancelled", "The side question was stopped"));
  actions.askSide("thread", "a", "Why?");
  await settle();
  expect(useStore.getState().sideQuestions.thread).toMatchObject([{ chat: "a", error: "Stopped" }]);
  expect(list()[0]).toMatchObject({ id: "a", running: false });
});

it("shows since when the context is compacted before the answer", () => {
  request.mockReturnValue(new Promise(() => undefined));
  actions.askSide("thread", "a", "Why?");
  const since = () => useStore.getState().sideQuestions.thread![0]!.progress?.compactingSince;
  deliver({ event: "thread.side", data: { threadId: "thread", chat: "a", answer: "", step: null, compactingSince: 5 } });
  expect(since()).toBe(5);
  deliver({ event: "thread.side", data: { threadId: "thread", chat: "a", answer: "", step: null } });
  expect(since()).toBeUndefined();
});

it("shows an answer while it grows, and then the kept one in its place", () => {
  request.mockReturnValue(new Promise(() => undefined));
  actions.askSide("thread", "a", "Why?");
  const progress = (chat: string, answer: string) => deliver({ event: "thread.side", data: { threadId: "thread", chat, answer, step: null } });
  const shown = () => useStore.getState().sideQuestions.thread!.map((entry) => entry.progress?.answer);
  expect(shown()).toEqual([undefined]);
  progress("a", "");
  expect(shown()).toEqual([""]);
  progress("a", "Be");
  progress("b", "Other");
  progress("a", "Because");
  expect(shown()).toEqual(["Because"]);

  const side = { id: "s", ts: 9, chat: "a", question: "Why?", answer: "Because." };
  deliver({ event: "thread.event", data: { threadId: "thread", seq: 1, event: { type: "side_answers", answers: [old, side] } } });
  expect(shown()).toEqual([]);
  expect(list().map(({ id, count }) => [id, count])).toEqual([["a", 1], ["old", 1]]);
});
