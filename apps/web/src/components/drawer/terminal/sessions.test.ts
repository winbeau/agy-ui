import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RpcFailure, type StatusListener } from "~/api/protocol";
import type { ServerEvent } from "~/api/types";
import type { Screen, ScreenEvents } from "./screen";

type Request = { method: string; params: Record<string, unknown>; resolve: (value?: unknown) => void; reject: (error: Error) => void };
type Panels = Record<string, { tabs: { kind: string; id?: string }[] }>;

const core = vi.hoisted(() => ({
  requests: [] as Request[],
  status: "open",
  event: (_: ServerEvent) => undefined as void,
  connection: (..._: Parameters<StatusListener>) => undefined as void,
  panels: (_: { panels: Panels }, __: { panels: Panels }) => undefined as void,
  screens: [] as { events: ScreenEvents; written: string[]; size: { cols: number; rows: number }; calls: string[]; selected: string }[],
  state: { route: { view: "thread", threadId: "t1" }, threads: { t1: { resumable: true } }, open: {} },
  canAsk: true,
  quoted: [] as string[][],
}));

vi.mock("~/api/client", () => ({
  client: () => ({
    status: () => core.status,
    request: (method: string, params: Record<string, unknown>) =>
      new Promise((resolve, reject) => core.requests.push({ method, params, resolve: (value = {}) => resolve(value), reject })),
    onEvent: (listener: typeof core.event) => (core.event = listener),
    onStatus: (listener: typeof core.connection) => (core.connection = listener),
  }),
}));
vi.mock("~/state/store", () => ({
  useStore: { subscribe: (listener: typeof core.panels) => (core.panels = listener), getState: () => core.state },
  canAskSide: () => core.canAsk,
  actions: {
    quoteAside: (...args: string[]) => {
      core.quoted.push(["ask", ...args]);
      return `side:${args[0]}`;
    },
  },
}));
vi.mock("../../chat/Composer", () => ({
  focusComposer: (key: string) => core.quoted.push(["focus", key]),
  insertComposerQuote: (...args: string[]) => core.quoted.push(["quote", ...args]),
}));
vi.mock("~/state/toast", () => ({ errorMessage: (error: Error) => error.message }));
vi.mock("./screen", () => ({
  loadFont: async () => undefined,
  createScreen: (_: HTMLElement, events: ScreenEvents): Screen => {
    const screen = { events, written: [] as string[], size: { cols: 80, rows: 24 }, calls: [] as string[], selected: "" };
    core.screens.push(screen);
    const call = (name: string) => () => void screen.calls.push(name);
    return {
      write: (bytes) => screen.written.push(new TextDecoder().decode(bytes)),
      size: () => screen.size,
      reset: call("reset"),
      fit: call("fit"),
      focus: call("focus"),
      dispose: call("dispose"),
      selected: () => screen.selected,
      clearSelection: call("clearSelection"),
    };
  },
}));

const container = () => {
  const element = { append: (host: { parentElement: unknown; isConnected: boolean }) => Object.assign(host, { parentElement: element, isConnected: true }) };
  return element as unknown as HTMLElement;
};
Object.assign(globalThis, {
  window: { addEventListener: () => undefined },
  ResizeObserver: class { observe() {} disconnect() {} },
  document: {
    activeElement: null,
    createElement: () => {
      const host = { parentElement: null, isConnected: false, remove: () => Object.assign(host, { parentElement: null, isConnected: false }) };
      return host;
    },
  },
});

const { attachTerminal, closeTerminal, restartTerminal } = await import("./sessions");

const settle = () => vi.advanceTimersByTimeAsync(100);
const sent = (method: string) => core.requests.filter((request) => request.method === method);
const output = (id: string, data: string) => core.event({ event: "terminal.output", data: { id, data: btoa(data) } });

async function openTerminal(tab: string, shellId = `shell-${tab}`) {
  const detach = attachTerminal(tab, "/w", container());
  await settle();
  sent("terminal.open").at(-1)!.resolve({ id: shellId, shell: "zsh" });
  await settle();
  return { detach, screen: core.screens.at(-1)! };
}

beforeEach(() => {
  vi.useFakeTimers();
  core.requests.length = 0;
  core.screens.length = 0;
  core.status = "open";
});
afterEach(() => {
  for (const tab of ["a", "b"]) closeTerminal(tab);
  vi.useRealTimers();
});

it("starts one shell per tab and keeps it while the tab is off screen", async () => {
  const { detach, screen } = await openTerminal("a");
  expect(sent("terminal.open")[0]!.params).toEqual({ cwd: "/w", cols: 80, rows: 24 });
  detach();
  output("shell-a", "still here");
  attachTerminal("a", "/w", container());
  await settle();
  expect(screen.written).toEqual(["still here"]);
  expect([sent("terminal.open").length, sent("terminal.close").length, core.screens.length]).toEqual([1, 0, 1]);
});

it("waits for the tab to come back when it left before the screen was ready", async () => {
  attachTerminal("a", "/w", container())();
  await settle();
  expect(sent("terminal.open")).toHaveLength(0);
  await openTerminal("a");
  expect(sent("terminal.open")).toHaveLength(1);
});

it("keeps what a shell prints before its name is known", async () => {
  attachTerminal("a", "/w", container());
  await settle();
  output("shell-a", "welcome");
  output("other", "not mine");
  sent("terminal.open")[0]!.resolve({ id: "shell-a", shell: "zsh" });
  await settle();
  expect(core.screens[0]!.written).toEqual(["welcome"]);
});

it("sends input in order, one message at a time", async () => {
  const { screen } = await openTerminal("a");
  for (const key of ["l", "s", "\r"]) screen.events.onInput(key);
  expect(sent("terminal.write").map(({ params }) => params.data)).toEqual(["l"]);
  sent("terminal.write")[0]!.resolve();
  await settle();
  expect(sent("terminal.write").map(({ params }) => params.data)).toEqual(["l", "s\r"]);
});

it("drops input typed while the connection is down", async () => {
  const { screen } = await openTerminal("a");
  core.status = "closed";
  screen.events.onInput("rm -r build\r");
  core.status = "open";
  screen.events.onInput("x");
  expect(sent("terminal.write").map(({ params }) => params.data)).toEqual(["x"]);
});

it("tells the shell its last size once a resize settles", async () => {
  const { screen } = await openTerminal("a");
  for (const cols of [90, 100]) {
    screen.size = { cols, rows: 24 };
    screen.events.onResize();
  }
  await settle();
  expect(sent("terminal.resize").map(({ params }) => params)).toEqual([{ id: "shell-a", cols: 100, rows: 24 }]);
});

it("ends a shell the core forgot while the connection was lost, and restarts it", async () => {
  const { screen } = await openTerminal("a");
  core.connection("open", { info: null, reconnected: true });
  sent("terminal.resize")[0]!.reject(new RpcFailure("disconnected", "Connection lost"));
  await settle();
  restartTerminal("a");
  expect(sent("terminal.open")).toHaveLength(1);
  core.connection("open", { info: null, reconnected: true });
  sent("terminal.resize")[1]!.reject(new RpcFailure("not_found", "no such terminal"));
  await settle();
  restartTerminal("a");
  await settle();
  expect(sent("terminal.open")).toHaveLength(2);
  expect(screen.calls).toContain("reset");
});

it("closes the shell when its tab is gone from every thread", async () => {
  const { screen } = await openTerminal("a");
  const both = { t1: { tabs: [{ kind: "terminal", id: "a" }] }, t2: { tabs: [{ kind: "home" }] } };
  core.panels({ panels: { ...both } }, { panels: both });
  expect(sent("terminal.close")).toHaveLength(0);
  core.panels({ panels: { t2: both.t2 } }, { panels: both });
  expect(sent("terminal.close").map(({ params }) => params)).toEqual([{ id: "shell-a" }]);
  expect(screen.calls).toContain("dispose");
});

it("closes a shell that starts after its tab was closed", async () => {
  attachTerminal("a", "/w", container());
  await settle();
  closeTerminal("a");
  sent("terminal.open")[0]!.resolve({ id: "late", shell: "zsh" });
  await settle();
  expect(sent("terminal.close").map(({ params }) => params)).toEqual([{ id: "late" }]);
});

it("quotes selected output into the open conversation or a side question", async () => {
  const { screen } = await openTerminal("a");
  screen.selected = "error: no such file   \n  at main.rs  ";
  expect([screen.events.onCommand("quote"), screen.events.onCommand("ask")]).toEqual([true, true]);
  expect(core.quoted).toEqual([
    ["quote", "t1", "error: no such file\n  at main.rs"],
    ["ask", "t1", "error: no such file\n  at main.rs"],
    ["focus", "side:t1"],
  ]);
  expect(screen.calls.filter((name) => name === "clearSelection")).toHaveLength(2);
});

it("leaves the key alone when nothing can be done with the selection", async () => {
  const { screen } = await openTerminal("a");
  core.quoted.length = 0;
  screen.selected = "   ";
  expect(screen.events.onCommand("quote")).toBe(false);
  screen.selected = "text";
  core.canAsk = false;
  expect(screen.events.onCommand("ask")).toBe(false);
  expect(core.quoted).toEqual([]);
});
