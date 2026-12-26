import { beforeEach, describe, expect, it, vi } from "vitest";

const api = { request: vi.fn(async () => ({})), start: () => undefined, status: () => "open", onStatus: () => () => undefined, onEvent: () => () => undefined };
vi.mock("~/api/client", () => ({ client: () => api, connection: () => api, isMock: false }));

const browser = vi.hoisted(() => {
  const listeners: Record<string, ((event: unknown) => void)[]> = {};
  const storage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  const listen = () => undefined;
  const location = { origin: "http://localhost", search: "", pathname: "/settings/voice", hash: "", protocol: "http:", hostname: "localhost" };
  const entries: { url: string; state: unknown }[] = [{ url: "/settings/voice", state: null }];
  let at = 0;
  const show = () => Object.assign(location, { pathname: entries[at]!.url.split("?")[0], search: entries[at]!.url.split("?")[1] ? `?${entries[at]!.url.split("?")[1]}` : "" });
  const go = (by: number) => {
    if (!entries[at + by]) return;
    at += by;
    show();
    for (const listener of listeners.popstate ?? []) listener({ state: entries[at]!.state });
  };
  const history = {
    get state() {
      return entries[at]!.state;
    },
    pushState(state: unknown, _: string, url: string) {
      entries.splice(++at, Infinity, { url, state });
      show();
    },
    replaceState(state: unknown, _: string, url = entries[at]!.url) {
      entries[at] = { url, state };
      show();
    },
    back: () => go(-1),
    forward: () => go(1),
  };
  Object.assign(globalThis, {
    window: globalThis,
    addEventListener: (type: string, listener: (event: unknown) => void) => void (listeners[type] ??= []).push(listener),
    matchMedia: () => ({ matches: false, addEventListener: listen }),
    localStorage: storage,
    sessionStorage: storage,
    location,
    history,
    document: {
      addEventListener: listen,
      querySelector: () => null,
      documentElement: { dataset: {}, classList: { toggle: listen }, style: { setProperty: listen, removeProperty: listen } },
    },
  });
  return { history, urls: () => entries.map((entry) => entry.url), url: () => entries[at]!.url };
});

const { actions, startSync, useStore } = await import("./store");

const page = () => {
  const { route } = useStore.getState();
  return route.view === "thread" ? route.threadId : route.view;
};
const section = () => useStore.getState().settingsSection;
const NEW = { view: "new", projectPath: null, agentId: null } as const;

it("shows settings opened by their address over a new conversation", () => {
  expect([page(), section()]).toEqual(["new", "voice"]);
});

describe("the settings route", () => {
  startSync();
  let before: number;
  beforeEach(() => {
    actions.closeSettings();
    actions.navigate({ view: "thread", threadId: `start-${Math.random()}` });
    actions.navigate({ view: "thread", threadId: "one" });
    before = browser.urls().length;
  });

  it("leaves the page in place and closes back to it", () => {
    actions.navigate({ view: "settings", section: "general" });
    expect([page(), section(), browser.url()]).toEqual(["one", "general", "/settings/general"]);
    actions.closeSettings();
    expect([page(), section(), browser.url()]).toEqual(["one", null, "/t/one"]);
  });

  it("is one step in the history, whichever sections were visited", () => {
    actions.navigate({ view: "settings", section: "general" });
    actions.navigate({ view: "settings", section: "storage" });
    expect(browser.urls()).toHaveLength(before + 1);
    browser.history.back();
    expect([page(), section()]).toEqual(["one", null]);
    browser.history.forward();
    expect([page(), section()]).toEqual(["one", "storage"]);
  });

  it("comes back over the same page from somewhere else", () => {
    actions.navigate({ view: "settings", section: "about" });
    actions.navigate({ view: "thread", threadId: "two" });
    expect([page(), section()]).toEqual(["two", null]);
    browser.history.back();
    expect([page(), section(), browser.url()]).toEqual(["one", "about", "/settings/about"]);
  });

  it("stays open when the page underneath changes by itself, and closes to the new one", () => {
    actions.navigate({ view: "settings", section: "agents" });
    actions.navigate(NEW, true);
    expect([page(), section(), browser.url()]).toEqual(["new", "agents", "/settings/agents"]);
    actions.closeSettings();
    expect([page(), section(), browser.url()]).toEqual(["new", null, "/new"]);
  });

  it("does nothing when closed twice", () => {
    actions.navigate({ view: "settings", section: "general" });
    actions.closeSettings();
    actions.closeSettings();
    expect(browser.url()).toBe("/t/one");
  });
});
