import { create } from "zustand";
import { client } from "~/api/client";
import { RpcFailure } from "~/api/protocol";
import type { ServerEvent } from "~/api/types";
import { actions, canAskSide, useStore } from "~/state/store";
import { errorMessage } from "~/state/toast";
import { focusComposer, insertComposerQuote } from "../../chat/Composer";
import type { SelectionCommand } from "./keys";
import type { Screen } from "./screen";
import { decodeBytes, quotableOutput, type SelectionBox, takeInput } from "./text";

/** A drag of the panel's edge changes the size many times; the shell hears of the last one. */
const RESIZE_DELAY_MS = 80;

export interface TerminalState {
  phase: "connecting" | "open" | "failed" | "ended";
  /** Name of the shell, once one has started. */
  shell: string | null;
  error: string | null;
  /** How the shell ended; null when nobody could tell. */
  code: number | null;
  /** Where selected output lies, while it can be quoted. */
  selection: SelectionBox | null;
}

/** One tab's terminal. It outlives the panel that shows it: `host` holds the screen and moves in
 * and out of the page, so the shell and its scrollback stay when the user looks elsewhere. */
interface Session {
  id: string;
  cwd: string;
  host: HTMLElement;
  screen: Screen | null;
  /** The core's name for the running shell. */
  shellId: string | null;
  starting: boolean;
  closed: boolean;
  input: string;
  sending: boolean;
  resizing: ReturnType<typeof setTimeout> | undefined;
}

const CONNECTING: TerminalState = { phase: "connecting", shell: null, error: null, code: null, selection: null };
const useTerminals = create<Record<string, TerminalState>>(() => ({}));

/** What a terminal tab shows around its screen. */
export function useTerminal(id: string): TerminalState {
  return useTerminals((s) => s[id]) ?? CONNECTING;
}

const sessions = new Map<string, Session>();
/** What a shell said before the answer that names it arrived. */
const early = new Map<string, { output: Uint8Array[]; exit: { code: number | null } | null }>();
let opening = 0;

function show(session: Session, state: Partial<TerminalState>) {
  if (session.closed) return;
  useTerminals.setState((all) => ({ [session.id]: { ...(all[session.id] ?? CONNECTING), ...state } }));
}

/** The open conversation, and what it can do with selected output. */
export function selectionTarget(state: ReturnType<typeof useStore.getState>) {
  const threadId = state.route.view === "thread" ? state.route.threadId : null;
  if (!threadId) return null;
  const summary = state.threads[threadId] ?? state.open[threadId]?.summary;
  return { threadId, quote: !!summary?.resumable, ask: canAskSide(state, threadId) };
}

/** Quotes a terminal's selected output into the open conversation, or into a new side question. */
export function runOnOutput(id: string, command: SelectionCommand): boolean {
  const screen = sessions.get(id)?.screen;
  const target = selectionTarget(useStore.getState());
  const text = screen && quotableOutput(screen.selected());
  if (!text || !target?.[command]) return false;
  screen.clearSelection();
  if (command === "ask") focusComposer(actions.quoteAside(target.threadId, text));
  else insertComposerQuote(target.threadId, text);
  return true;
}

/** Hides the buttons for the selection while the next one is being made. */
export function hideSelection(id: string) {
  const session = sessions.get(id);
  if (session && useTerminals.getState()[id]?.selection) show(session, { selection: null });
}

function closeShell(shellId: string) {
  void client().request("terminal.close", { id: shellId }).catch(() => undefined);
}

function ended(session: Session, code: number | null) {
  session.shellId = null;
  session.input = "";
  clearTimeout(session.resizing);
  show(session, { phase: "ended", code });
}

/** A refused request means the core no longer has the shell. One lost with the connection says
 * nothing about it. */
function refused(session: Session, shellId: string, error: unknown) {
  if (session.shellId !== shellId || !(error instanceof RpcFailure) || error.code === "disconnected") return;
  closeShell(shellId);
  ended(session, null);
}

/** Sends input in order, one message at a time, so quick keystrokes travel together. */
function sendInput(session: Session) {
  const { shellId } = session;
  if (session.sending || !session.input || !shellId) return;
  if (client().status() !== "open") {
    // Typing into a frozen terminal must not run once the connection is back.
    session.input = "";
    return;
  }
  const [data, rest] = takeInput(session.input);
  session.input = rest;
  session.sending = true;
  client()
    .request("terminal.write", { id: shellId, data })
    .catch((error: unknown) => refused(session, shellId, error))
    .finally(() => {
      session.sending = false;
      sendInput(session);
    });
}

function sendSize(session: Session) {
  const { shellId, screen } = session;
  if (!shellId || !screen || client().status() !== "open") return;
  client()
    .request("terminal.resize", { id: shellId, ...screen.size() })
    .catch((error: unknown) => refused(session, shellId, error));
}

function onEvent(event: ServerEvent) {
  if (event.event !== "terminal.output" && event.event !== "terminal.exit") return;
  const { id } = event.data;
  const session = [...sessions.values()].find(({ shellId }) => shellId === id);
  if (session) {
    if (event.event === "terminal.output") session.screen?.write(decodeBytes(event.data.data));
    else ended(session, event.data.code);
    return;
  }
  if (opening === 0) return;
  const held = early.get(id) ?? { output: [], exit: null };
  if (event.event === "terminal.output") held.output.push(decodeBytes(event.data.data));
  else held.exit = { code: event.data.code };
  early.set(id, held);
}

async function openShell(session: Session, screen: Screen) {
  const size = screen.size();
  opening += 1;
  try {
    const { id, shell } = await client().request("terminal.open", { cwd: session.cwd, ...size });
    if (session.closed) {
      closeShell(id);
      return;
    }
    session.shellId = id;
    show(session, { phase: "open", shell });
    const held = early.get(id);
    for (const bytes of held?.output ?? []) screen.write(bytes);
    const now = screen.size();
    if (held?.exit) ended(session, held.exit.code);
    else if (now.cols !== size.cols || now.rows !== size.rows) sendSize(session);
  } finally {
    opening -= 1;
    if (opening === 0) early.clear();
  }
}

async function start(session: Session) {
  if (session.starting || session.shellId) return;
  session.starting = true;
  show(session, { ...CONNECTING });
  try {
    if (!session.screen) {
      const { createScreen, loadFont } = await import("./screen");
      await loadFont();
      // Off the page nothing can be measured; showing the tab again starts over from here.
      if (session.closed || !session.host.isConnected) return;
      session.screen = createScreen(session.host, {
        onInput: (data) => {
          if (!session.shellId) return;
          session.input += data;
          sendInput(session);
        },
        onResize: () => {
          clearTimeout(session.resizing);
          session.resizing = setTimeout(() => sendSize(session), RESIZE_DELAY_MS);
        },
        onSelection: (selection) => (selection ? show(session, { selection }) : hideSelection(session.id)),
        onCommand: (command) => runOnOutput(session.id, command),
      });
      session.screen.focus();
    }
    await openShell(session, session.screen);
  } catch (error) {
    show(session, { phase: "failed", error: errorMessage(error) });
  } finally {
    session.starting = false;
  }
}

/** Starts a new shell in a tab whose shell ended or never started. */
export function restartTerminal(id: string) {
  const session = sessions.get(id);
  if (!session || session.starting || session.shellId) return;
  session.screen?.reset();
  session.screen?.focus();
  void start(session);
}

export function closeTerminal(id: string) {
  const session = sessions.get(id);
  if (!session) return;
  sessions.delete(id);
  session.closed = true;
  clearTimeout(session.resizing);
  if (session.shellId) closeShell(session.shellId);
  session.screen?.dispose();
  session.host.remove();
  useTerminals.setState(({ [id]: _, ...others }) => others, true);
}

/** A click on a tab brings its terminal to the front for typing; arriving by keyboard or with
 * another conversation leaves the focus where it was. */
function wantsFocus() {
  const tab = document.activeElement?.closest('[role="tab"]');
  return !!tab && !tab.matches(":focus-visible");
}

/** Puts a tab's terminal on screen, starting its shell the first time. Returns how to take it off
 * again, which leaves the shell running. */
export function attachTerminal(id: string, cwd: string, container: HTMLElement): () => void {
  listen();
  let session = sessions.get(id);
  if (!session) {
    const host = document.createElement("div");
    host.className = "size-full";
    session = { id, cwd, host, screen: null, shellId: null, starting: false, closed: false, input: "", sending: false, resizing: undefined };
    sessions.set(id, session);
  }
  const { host } = session;
  const attached = session;
  container.append(host);
  const observer = new ResizeObserver(() => attached.screen?.fit());
  observer.observe(container);
  if (!attached.screen) void start(attached);
  else if (wantsFocus()) attached.screen.focus();
  return () => {
    observer.disconnect();
    if (host.parentElement === container) host.remove();
  };
}

let listening = false;

function listen() {
  if (listening) return;
  listening = true;
  client().onEvent(onEvent);
  client().onStatus((status, { reconnected }) => {
    // The core may have restarted meanwhile. Asking about each shell tells which are gone.
    if (status === "open" && reconnected) for (const session of sessions.values()) sendSize(session);
  });
  useStore.subscribe(({ panels }, previous) => {
    if (panels === previous.panels || sessions.size === 0) return;
    const tabs = new Set(Object.values(panels).flatMap((panel) => panel.tabs.map((tab) => (tab.kind === "terminal" ? tab.id : null))));
    for (const id of [...sessions.keys()]) if (!tabs.has(id)) closeTerminal(id);
  });
  // A page that goes away for good forgets its tabs, and with them these shells.
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) for (const id of [...sessions.keys()]) closeTerminal(id);
  });
}
