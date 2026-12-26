import { version } from "../../package.json";
import { exitCodeOf } from "~/components/chat/ChildOutcome";
import { diffStats } from "~/components/chat/diffLines";
import { subagentItems } from "~/components/chat/subagent";
import { sideChatOf } from "~/lib/sideChats";
import { resolve } from "./attachments";
import type {
  AgentInfo,
  ContentBlock,
  Item,
  ItemOf,
  Project,
  QueuedMessage,
  RawEntry,
  ServerEvent,
  SideAnswer,
  ThreadEvent,
  ThreadSummary,
  VoiceModelInfo,
  VoiceStatus,
  SavedHost,
} from "~/api/types";
import {
  type AuthApi,
  type ConnectionStatus,
  type Method,
  type Params,
  type Result,
  RpcFailure,
  type StatusListener,
  type Transport,
} from "~/api/protocol";
import {
  HOME,
  USER,
  type MockThread,
  agentOptions,
  agents as agentFixtures,
  buildThreads,
  fileTree,
  projects as projectFixtures,
  remote as remoteFixture,
  settings as settingsFixture,
} from "./fixtures";
import { type ProjectChange, projectChanges, projectFiles } from "./files";
import { buildSwarms, postNext, readArtifact, readBoard, summaryOf } from "./swarm";
import { MockShell } from "./terminal";

/** Shown for a file that the sample projects mention but do not contain. */
const MOCK_FILE = `export function sample() {
  return "This file is part of the demo.";
}
`;

/** The sample project a folder belongs to, by name. */
const projectOf = (cwd: string) => (cwd.startsWith(`${HOME}/Projects/`) ? cwd.slice(`${HOME}/Projects/`.length).split("/", 1)[0]! : "");

const filesOf = (cwd: string) => projectFiles[projectOf(cwd)] ?? {};

/** The text of a sample file by its absolute path. */
function fileText(path: string) {
  const project = projectOf(path);
  return project ? (projectFiles[project]?.[path.slice(`${HOME}/Projects/${project}/`.length)] ?? null) : null;
}

function changeStats(cwd: string, { path, before }: ProjectChange) {
  return diffStats([{ type: "diff", path, oldText: before, newText: filesOf(cwd)[path] ?? "", unified: null }]);
}

function gitStatusShort(cwd: string) {
  return (projectChanges[projectOf(cwd)] ?? []).map(({ path, status }) => `${status === "untracked" ? "??" : " M"} ${path}`).join("\n");
}

function gitDiffStat(cwd: string) {
  const known = (projectChanges[projectOf(cwd)] ?? []).filter(({ status }) => status !== "untracked");
  if (known.length === 0) return "";
  const stats = known.map((change) => ({ path: change.path, ...changeStats(cwd, change) }));
  const width = Math.max(...stats.map(({ path }) => path.length));
  const sum = (key: "additions" | "deletions") => stats.reduce((total, entry) => total + entry[key], 0);
  const lines = stats.map(({ path, additions, deletions }) => ` ${path.padEnd(width)} | ${String(additions + deletions).padStart(2)} ${"+".repeat(additions)}${"-".repeat(deletions)}`);
  return [...lines, ` ${known.length} files changed, ${sum("additions")} insertions(+), ${sum("deletions")} deletions(-)`].join("\n");
}

type Run = { cancelled: boolean; resolveRequest?: (optionId: string) => void };

/** Part of every answer: a visitor of the published demo should not take the sample text for a model. */
const DEMO_NOTE = "This is the demo, so no model has read your message.";

const MOCK_CLEANUP_MODEL_ID = "cleanup-qwen3-4b";
const MOCK_CLEANUP_DOWNLOAD_BYTES = 2_497_281_120;

const MOCK_VOICE_MODELS: Omit<VoiceModelInfo, "installed" | "installedBytes" | "active">[] = [
  { id: "qwen3-asr-1.7b", name: "Qwen3-ASR 1.7B (Q8_0)", description: "", downloadBytes: 3_346_000_000, nativePunctuation: true, gpuAccelerated: true },
  { id: "qwen3-asr", name: "Qwen3-ASR 0.6B (int8)", description: "", downloadBytes: 878_702_423, nativePunctuation: true, gpuAccelerated: false },
  { id: "funasr-nano", name: "Fun-ASR-Nano (int8)", description: "", downloadBytes: 841_730_611, nativePunctuation: true, gpuAccelerated: false },
  { id: "sense-voice", name: "SenseVoice-Small + Punctuation", description: "", downloadBytes: 227_720_639, nativePunctuation: false, gpuAccelerated: false },
];

const SWARM_POST_MS = 7000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function mergePatch(target: unknown, patch: unknown): unknown {
  if (patch === null || typeof patch !== "object" || Array.isArray(patch)) return patch;
  const out: Record<string, unknown> =
    target && typeof target === "object" && !Array.isArray(target) ? { ...(target as Record<string, unknown>) } : {};
  for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
    if (value === null) delete out[key];
    else out[key] = mergePatch(out[key], value);
  }
  return out;
}

function textOf(item: Item): string {
  switch (item.type) {
    case "user_message":
      return item.content.map((block) => (block.type === "text" ? block.text : "")).join(" ");
    case "agent_message":
    case "reasoning":
      return item.text;
    default:
      return "";
  }
}

const remoteParam = new URLSearchParams(location.search).get("remote");
/** `?hosts` saves two other hosts; `?hosts=offline|unpaired|incompatible` keeps them from answering. */
const hostsParam = new URLSearchParams(location.search).get("hosts");
const HOST_NAMES: Record<string, string> = { a1b2c3d4e5f60718: "oracle-london", "0f1e2d3c4b5a6978": "studio-mac" };
/** `?setup` starts with remote access off, on a tailnet without HTTPS certificates. */
const tailscaleSetup = new URLSearchParams(location.search).has("setup");
/** `?optionsFail=<agent>` makes that agent's option read fail, to show the retry state. */
const failingOptions = new URLSearchParams(location.search).get("optionsFail");
/** Agents that report options only from a live session, like ACP agents without a cache. */
const SESSION_OPTIONS = new Set(["devin"]);

function escapeHtml(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Codex-like dependency: the small model has fewer reasoning levels. */
function withSelection(options: { options: Result<"agents.options">["options"]; commands: Result<"agents.options">["commands"] }, selected: Record<string, string>) {
  const model = selected.model;
  const result = structuredClone(options);
  for (const option of result.options) {
    if (selected[option.id]) option.currentValue = selected[option.id]!;
    if (option.category === "thought_level" && model?.includes("mini")) {
      option.choices = option.choices.filter((choice) => choice.value === "low" || choice.value === "medium");
      if (!option.choices.some((choice) => choice.value === option.currentValue)) option.currentValue = "medium";
    }
  }
  return result;
}

const LIVE_USAGE = { input: 14_200, cachedInput: 9_800, output: 420, reasoning: 120, contextUsed: 14_620, contextWindow: 272_000 };

/** The whole Verre protocol, in the browser, over fixtures. */
/** Leaves finished tool bodies out of a page as the core does, but whatever their size. */
function collapse(item: Item): Item {
  if (item.type !== "tool_call" || item.status === "in_progress" || item.status === "pending") return item;
  const files = item.content.flatMap((block) => (block.type === "diff" ? [{ path: block.path, ...diffStats([block]) }] : []));
  return { ...item, input: null, output: null, content: [{ type: "omitted", files, exitCode: exitCodeOf(item), subagent: !!subagentItems(item) }] };
}

/** `?update` offers this version; its interface comes with a reload, the rest waits. */
const NEXT_VERSION = "9.9.9";
const UPDATE_KEY = "agy-ui:mock-update";
const updateOffered = new URLSearchParams(location.search).has("update");

export class MockTransport implements Transport {
  private eventListeners = new Set<(event: ServerEvent) => void>();
  private statusListeners = new Set<StatusListener>();
  private current: ConnectionStatus = "closed";
  private threads = new Map<string, MockThread>();
  private seq = new Map<string, number>();
  private opened = new Set<string>();
  private agents: AgentInfo[] = structuredClone(agentFixtures);
  private projects: Project[] = structuredClone(projectFixtures);
  private settings = structuredClone(settingsFixture);
  private remote = structuredClone(
    tailscaleSetup
      ? { ...remoteFixture, enabled: false, tailscale: { ...remoteFixture.tailscale, httpsReady: false, serveUrl: null } }
      : remoteFixture,
  );
  private nextOrdinal = new Map<string, number>();
  private runs = new Map<string, Run>();
  private queues = new Map<string, QueuedMessage[]>();
  private sending = new Map<string, () => void>();
  private sideAnswers = new Map<string, SideAnswer[]>([
    [
      "antigravity:7c1f0a52-4be8-4d0e-9a63-2f5d18c7b9e4",
      [{ id: "side-1", ts: Date.now() - 20 * 60_000, chat: "side-chat-1", question: "Which member owns the translations?", answer: "**@copy-i18n**. It translates the new keys into eight languages and is waiting for an answer about the width of the pill." }],
    ],
  ]);
  private sideStops = new Set<string>();
  private counter = 0;
  private voiceInstalled = new Set<string>();
  private storage = { quickChats: null as string | null, voice: null as string | null, earlier: [] as string[] };
  private diagnosticsCleared = false;
  private prepared = new Set<string>();
  private prefs: unknown = null;
  private swarms = buildSwarms();
  private terminals = new Map<string, MockShell>();
  private swarmTimer: ReturnType<typeof setInterval> | undefined;
  private hosts: SavedHost[] =
    hostsParam === null
      ? []
      : Object.entries(HOST_NAMES).map(([id, name]) => ({ id, name, address: `https://${name}.example.ts.net:8443` }));
  private readonly remoteClient: boolean;

  constructor(private readonly hostId: string | null = null) {
    this.remoteClient = hostId !== null || remoteParam !== null;
    for (const thread of buildThreads()) this.threads.set(thread.summary.id, thread);
    this.refreshProjectCounts();
  }

  stop() {
    this.current = "closed";
    clearInterval(this.swarmTimer);
  }

  start() {
    this.current = "connecting";
    for (const listener of this.statusListeners) listener("connecting", { info: null, reconnected: false });
    if (this.hostId && hostsParam) {
      setTimeout(() => {
        this.current = "closed";
        for (const listener of this.statusListeners) listener("closed", { info: null, reconnected: false });
      }, 20);
      return;
    }
    setTimeout(() => {
      this.current = "open";
      const info = this.handlers["app.hello"]({ clientName: "verre-web", protocolVersion: 1 }) as Result<"app.hello">;
      for (const listener of this.statusListeners) listener("open", { info, reconnected: false });
    }, 20);
  }

  status() {
    return this.current;
  }

  onEvent(listener: (event: ServerEvent) => void) {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  onStatus(listener: StatusListener) {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  async request<M extends Method>(method: M, params: Params<M>, options?: { signal?: AbortSignal }): Promise<Result<M>> {
    if (options?.signal?.aborted) throw new DOMException("Request aborted", "AbortError");
    // Leaving one board and opening the next must arrive in that order, as over one socket.
    await sleep(method === "swarm.watch" ? 10 : 10 + Math.random() * 40);
    if (options?.signal?.aborted) throw new DOMException("Request aborted", "AbortError");
    const handler = this.handlers[method] as unknown as ((params: Params<M>) => Result<M> | Promise<Result<M>>) | undefined;
    if (!handler) throw new RpcFailure("bad_request", `Unknown method ${method}`);
    return structuredClone(await handler(structuredClone(params)));
  }

  private updateProgress(stage: string, done = 1) {
    const size = 9_000_000;
    this.emit({
      event: "update.progress",
      data: { stage, interface: stage === "waiting" ? NEXT_VERSION : null, downloadedBytes: size * done, totalBytes: size, done: stage === "restarting", error: null },
    });
  }

  private emit(event: ServerEvent) {
    const copy = structuredClone(event);
    for (const listener of this.eventListeners) listener(copy);
  }

  private threadEvent(threadId: string, event: ThreadEvent) {
    const seq = (this.seq.get(threadId) ?? 0) + 1;
    this.seq.set(threadId, seq);
    if (this.opened.has(threadId)) this.emit({ event: "thread.event", data: { threadId, seq, event } });
  }

  private thread(threadId: string) {
    const thread = this.threads.get(threadId);
    if (!thread) throw new RpcFailure("not_found", `No thread ${threadId}`);
    return thread;
  }

  private swarm(sessionId: string) {
    return this.swarms.find(({ board }) => board.sessionId === sessionId.replace(/^antigravity:/, ""));
  }

  private refreshProjectCounts() {
    for (const project of this.projects) {
      const threads = [...this.threads.values()].filter((t) => t.summary.cwd === project.path && !t.summary.parent);
      project.threadCount = threads.length;
      project.lastActivityAt = threads.reduce<number | null>((max, t) => Math.max(max ?? 0, t.summary.updatedAt), null);
      const roots = threads.filter((t) => !t.summary.internal);
      project.rootThreadCount = roots.length;
      project.lastRootActivityAt = roots.reduce<number | null>((max, t) => Math.max(max ?? 0, t.summary.updatedAt), null);
    }
  }

  private updateSummary(thread: MockThread, patch: Partial<ThreadSummary>) {
    Object.assign(thread.summary, patch, { updatedAt: Date.now() });
    this.threadEvent(thread.summary.id, { type: "summary", thread: thread.summary });
    this.emit({ event: "threads.upserted", data: { threads: [thread.summary] } });
  }

  private ordinal(thread: MockThread) {
    const next = (this.nextOrdinal.get(thread.summary.id) ?? thread.items.at(-1)?.ordinal ?? 0) + 1;
    this.nextOrdinal.set(thread.summary.id, next);
    return next;
  }

  private addItem<T extends Item>(thread: MockThread, item: T) {
    thread.items.push(item);
    this.threadEvent(thread.summary.id, { type: "item_added", item });
    return item;
  }

  private updateItem(thread: MockThread, item: Item) {
    const index = thread.items.findIndex((existing) => existing.id === item.id);
    if (index >= 0) thread.items[index] = item;
    this.threadEvent(thread.summary.id, { type: "item_updated", item });
  }

  private raw(thread: MockThread, direction: RawEntry["direction"], text: string) {
    thread.raw.push({ ts: Date.now(), direction, text });
  }

  private base(thread: MockThread, turnId: string) {
    return { id: `live-${++this.counter}`, ordinal: this.ordinal(thread), ts: Date.now(), turnId };
  }

  private async stream(thread: MockThread, item: ItemOf<"agent_message"> | ItemOf<"reasoning">, text: string, run: Run) {
    for (const word of text.split(/(?<=\s)/)) {
      if (run.cancelled) break;
      await sleep(18 + Math.random() * 30);
      item.text += word;
      this.threadEvent(thread.summary.id, { type: "text_delta", itemId: item.id, delta: word });
    }
    item.streaming = false;
    this.updateItem(thread, { ...item });
    this.raw(thread, "received", JSON.stringify({ method: "item/completed", params: { item: { type: item.type, text: item.text } } }));
  }

  /** Runs a command as a tool call: started, then finished with its output. False once the turn was stopped. */
  private async command(thread: MockThread, turnId: string, run: Run, title: string, output: string, ms: number) {
    const terminal = { type: "terminal" as const, command: title, cwd: thread.summary.cwd };
    const call = this.addItem(thread, {
      ...this.base(thread, turnId),
      type: "tool_call",
      callId: `call-live-${this.counter}`,
      kind: "execute",
      name: "run_command",
      title,
      status: "in_progress",
      input: { command: title },
      output: null,
      content: [{ ...terminal, output: "", exitCode: null }],
      locations: [],
      childThreadIds: [],
    } satisfies ItemOf<"tool_call">);
    await sleep(ms);
    this.updateItem(thread, run.cancelled ? { ...call, status: "cancelled" } : { ...call, status: "completed", content: [{ ...terminal, output, exitCode: 0 }] });
    return !run.cancelled;
  }

  private say(thread: MockThread, turnId: string, text: string, run: Run) {
    return this.stream(thread, this.addItem(thread, { ...this.base(thread, turnId), type: "agent_message", text: "", streaming: true }), text, run);
  }

  private queueOf(threadId: string) {
    return this.queues.get(threadId) ?? [];
  }

  private setQueue(threadId: string, messages: QueuedMessage[]) {
    this.queues.set(threadId, messages);
    this.threadEvent(threadId, { type: "queue", messages });
  }

  private runQueued(thread: MockThread) {
    const [next, ...rest] = this.queueOf(thread.summary.id);
    if (!next) return;
    this.setQueue(thread.summary.id, rest);
    void this.runTurn(thread, next.content);
  }

  private endTurn(thread: MockThread, turnId: string, stopReason: ItemOf<"turn_end">["stopReason"], durationMs: number) {
    const chosen = (category: string) => thread.options.find((option) => option.category === category)?.currentValue ?? null;
    const run = { model: chosen("model"), effort: chosen("thought_level"), thinkingMs: 1200 };
    this.addItem(thread, { ...this.base(thread, turnId), type: "turn_end", stopReason, durationMs, usage: LIVE_USAGE, run });
    thread.usage = { ...thread.usage, lastTurn: LIVE_USAGE };
    this.threadEvent(thread.summary.id, { type: "usage", usage: thread.usage });
    this.updateSummary(thread, { status: "idle" });
    if (stopReason === "end_turn") this.emit({ event: "thread.completed", data: { thread: thread.summary } });
  }

  private async runTurn(thread: MockThread, content: ContentBlock[]) {
    const threadId = thread.summary.id;
    const run: Run = { cancelled: false };
    this.runs.set(threadId, run);
    const turnId = `turn-${++this.counter}`;
    const started = Date.now();
    const prompt = content
      .map((block) => (block.type === "text" ? block.text : block.type === "file" ? `@${block.path}` : "[image]"))
      .join(" ");
    this.raw(thread, "sent", JSON.stringify({ jsonrpc: "2.0", id: this.counter, method: "session/prompt", params: { sessionId: thread.summary.nativeId, prompt: content } }));
    this.addItem(thread, { ...this.base(thread, turnId), type: "user_message", content });
    this.updateSummary(thread, { status: "running", live: true, preview: prompt.slice(0, 80) });

    const finish = (stopReason: ItemOf<"turn_end">["stopReason"]) => {
      this.endTurn(thread, turnId, stopReason, Date.now() - started);
      this.runs.delete(threadId);
      if (stopReason === "end_turn") this.runQueued(thread);
    };

    const cwd = thread.summary.cwd ?? HOME;
    const changes = gitStatusShort(cwd);
    await sleep(300);
    const reasoning = this.addItem(thread, { ...this.base(thread, turnId), type: "reasoning", text: "", streaming: true });
    await this.stream(thread, reasoning, "A short look at the folder is enough before I answer.", run);
    if (run.cancelled) return finish("cancelled");
    if (changes) {
      if (!(await this.command(thread, turnId, run, "git status --short", changes, 900))) return finish("cancelled");
      await sleep(400);
      if (!(await this.command(thread, turnId, run, "git diff --stat", gitDiffStat(cwd), 700))) return finish("cancelled");
    } else if (!(await this.command(thread, turnId, run, "ls", this.names(cwd).join("\n"), 900))) return finish("cancelled");
    await sleep(300);

    const command = projectOf(cwd) ? "pnpm test" : "date";
    await this.say(
      thread,
      turnId,
      `${DEMO_NOTE} In the app it goes to \`agy\` on your Mac exactly as you typed it, and the answer appears here, after the steps it took.\n\nWhen \`agy\` wants to run a command that needs your permission, it asks like this:`,
      run,
    );
    if (run.cancelled) return finish("cancelled");

    await sleep(250);
    const request = this.addItem(thread, {
      ...this.base(thread, turnId),
      type: "request",
      requestId: `req-live-${this.counter}`,
      callId: null,
      title: "Allow this command?",
      detail: command,
      body: {
        type: "permission",
        options: [
          { id: "allow", label: "Allow once", kind: "allow_once" },
          { id: "always", label: "Always allow", kind: "allow_always" },
          { id: "reject", label: "Reject", kind: "reject_once" },
        ],
      },
      blocking: true,
      resolution: null,
    } satisfies ItemOf<"request">);
    this.updateSummary(thread, { status: "awaiting_input" });
    const optionId = await new Promise<string>((resolve) => {
      run.resolveRequest = resolve;
    });
    run.resolveRequest = undefined;
    this.updateItem(thread, { ...request, resolution: run.cancelled ? { type: "cancelled" } : { type: "selected", optionId } });
    if (run.cancelled) return finish("cancelled");
    this.updateSummary(thread, { status: "running" });

    if (optionId !== "reject") {
      const output = command === "date" ? new Date().toString() : " Test Files  12 passed (12)\n      Tests  96 passed (96)\n   Duration  1.84s";
      if (!(await this.command(thread, turnId, run, command, output, 1200))) return finish("cancelled");
    }
    await this.say(
      thread,
      turnId,
      optionId === "reject"
        ? `Understood, \`${command}\` did not run.\n\n${DEMO_NOTE} The steps above are sample data, like everything else here.`
        : `\`${command}\` ran, and its output is with the other steps above.${changes ? " The changed files are in the **Review** tab of the side panel." : ""}\n\n${DEMO_NOTE} The steps are sample data, like everything else here.`,
      run,
    );
    finish(run.cancelled ? "cancelled" : "end_turn");
  }

  /** A message into the turn of a swarm that is already at work: the agent answers and goes back to waiting. */
  private async steer(thread: MockThread, content: ContentBlock[]) {
    const run: Run = { cancelled: false };
    this.runs.set(thread.summary.id, run);
    const waiting = thread.items.at(-1)!;
    const turnId = waiting.turnId ?? `turn-${++this.counter}`;
    if (waiting.type === "tool_call") this.updateItem(thread, { ...waiting, status: "completed" });
    this.addItem(thread, { ...this.base(thread, turnId), type: "user_message", content });
    await sleep(600);
    await this.say(thread, turnId, `${DEMO_NOTE} In the app it reaches the agent while it works, without stopping it.`, run);
    this.runs.delete(thread.summary.id);
    if (run.cancelled) return this.endTurn(thread, turnId, "cancelled", Date.now() - (waiting.ts ?? Date.now()));
    if (waiting.type === "tool_call") this.addItem(thread, { ...waiting, ...this.base(thread, turnId), callId: `call-live-${this.counter}`, status: "in_progress" });
  }

  private voiceStatus(): VoiceStatus {
    const activeModelId = this.settings.voice.modelId ?? "sense-voice";
    const models = MOCK_VOICE_MODELS.map((model) => ({
      ...model,
      installed: this.voiceInstalled.has(model.id),
      installedBytes: this.voiceInstalled.has(model.id) ? model.downloadBytes : 0,
      active: model.id === activeModelId,
    }));
    const active = models.find((model) => model.active) ?? models[0]!;
    const endpoint = !!this.settings.voice.endpointUrl;
    const cleanupMode = this.settings.voice.cleanupMode ?? (this.settings.voice.cleanupUrl ? "clean" : "off");
    const cleanupProvider = this.settings.voice.cleanupProvider ?? (this.settings.voice.cleanupUrl ? "endpoint" : "local");
    const cleanupInstalled = this.voiceInstalled.has(MOCK_CLEANUP_MODEL_ID);
    const cleanupInstalledBytes = cleanupInstalled ? MOCK_CLEANUP_DOWNLOAD_BYTES : 0;
    const cleanupReady =
      cleanupMode !== "off" && (cleanupProvider === "local" ? cleanupInstalled : !!this.settings.voice.cleanupUrl);
    return {
      supported: true,
      installed: active.installed,
      installing: false,
      ready: endpoint || active.installed,
      mode: endpoint ? "endpoint" : active.installed ? "local" : "uninstalled",
      modelName: active.name,
      downloadBytes: active.downloadBytes,
      installedBytes: models.reduce((sum, model) => sum + model.installedBytes, 0) + cleanupInstalledBytes,
      error: null,
      activeModelId,
      models,
      languageHint: !!this.settings.voice.endpointUrl || activeModelId !== "qwen3-asr",
      cleanup: cleanupReady,
      accelerator: "metal",
      acceleratorLabel: "Apple Metal",
      acceleratorVerified: false,
      acceleratorWarning: null,
      vadInstalled: true,
      cleanupMode,
      cleanupProvider,
      cleanupSupported: true,
      cleanupInstalled,
      cleanupDownloadBytes: MOCK_CLEANUP_DOWNLOAD_BYTES,
      cleanupInstalledBytes,
      cleanupModelName: "Qwen3-4B Instruct (Q4_K_M)",
    };
  }

  private quickChatDirs() {
    const fallback = `${HOME}/.agy-ui/scratch`;
    return [...new Set([this.storage.quickChats ?? fallback, ...[...this.storage.earlier].reverse(), fallback])];
  }

  private storageStatus(): Result<"storage.status"> {
    const [current, ...earlier] = this.quickChatDirs();
    const fallback = `${HOME}/.agy-ui/scratch`;
    const folder = (path: string, custom: boolean, bytes: number) => ({ path, custom, bytes });
    const quickBytes = (path: string) => (path === fallback ? 1_754_000_000 : 0);
    const parts = [
      { kind: "index" as const, bytes: 201_000_000 },
      { kind: "browser" as const, bytes: 126_000_000 },
      { kind: "diagnostics" as const, bytes: this.diagnosticsCleared ? 270_000 : 31_400_000 },
      { kind: "attachments" as const, bytes: 6_300_000 },
      { kind: "other" as const, bytes: 1_100_000 },
    ];
    return {
      data: folder(`${HOME}/.agy-ui`, false, parts.reduce((total, part) => total + part.bytes, 0)),
      dataParts: parts,
      quickChats: folder(current!, current !== fallback, quickBytes(current!)),
      earlierQuickChats: earlier.map((path) => folder(path, path !== fallback, quickBytes(path))),
      voice: folder(this.storage.voice ?? `${HOME}/.agy-ui/voice`, this.storage.voice !== null, this.voiceStatus().installedBytes),
    };
  }

  private async setStorage(params: Params<"storage.set">): Promise<Result<"storage.set">> {
    this.desktopOnly();
    const path = params.path?.trim() || null;
    const known = params.kind === "quick_chats" && path !== null && this.storage.earlier.includes(path);
    const listed = path === null ? [] : (Object.entries(fileTree).find(([key]) => key.toLowerCase() === path.toLowerCase())?.[1] ?? []);
    if (path && !known && (listed.length > 0 || path.toLowerCase().startsWith(`${HOME}/.agy-ui`.toLowerCase())))
      throw new RpcFailure("bad_request", `${path} is not empty. Choose an empty or new folder.`);
    if (params.kind === "quick_chats") {
      const previous = this.storage.quickChats;
      if (previous && previous !== path && !this.storage.earlier.includes(previous)) this.storage.earlier.push(previous);
      this.storage.earlier = this.storage.earlier.filter((dir) => dir !== path);
      this.storage.quickChats = path;
    } else {
      const total = this.voiceStatus().installedBytes;
      for (let copied = 0; total > 0 && copied < total; copied = Math.min(total, copied + total / 8)) {
        this.emit({ event: "voice.progress", data: { stage: "moving", downloadedBytes: copied, totalBytes: total, done: false, error: null } });
        await sleep(250);
      }
      this.emit({ event: "voice.progress", data: { stage: "moving", downloadedBytes: 0, totalBytes: 0, done: true, error: null } });
      this.storage.voice = path;
    }
    const status = this.storageStatus();
    this.emit({ event: "storage.updated", data: { status } });
    return status;
  }

  private desktopOnly() {
    if (this.remoteClient) throw new RpcFailure("unauthorized", "Local authentication required");
  }

  /** `?startup=<ms>` makes the agent take that long before a message reaches it. */
  private starting(clientMessageId: string | undefined | null) {
    const ms = Number(new URLSearchParams(location.search).get("startup"));
    if (!ms || !clientMessageId) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const done = (settle: () => void) => {
        this.sending.delete(clientMessageId);
        settle();
      };
      const timer = setTimeout(() => done(resolve), ms);
      this.sending.set(clientMessageId, () => {
        clearTimeout(timer);
        done(() => reject(new RpcFailure("cancelled", "The message was not sent")));
      });
    });
  }

  private startThread(params: Params<"threads.start">): Result<"threads.start"> {
    const trimmed = params.cwd.trim();
    if (this.remoteClient && trimmed && !this.projects.some((p) => p.path === trimmed))
      throw new RpcFailure("unauthorized", "Remote devices can only start threads in known project folders");
    const agent = this.agents.find((a) => a.id === params.agentId);
    if (!agent?.installed) throw new RpcFailure("agent_unavailable", agent?.error ?? "Agent not available");
    if (agent.auth.state === "required") throw new RpcFailure("auth_required", `${agent.name} needs you to sign in first`);
    const nativeId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const id = `${params.agentId}:${nativeId}`;
    const cwd = trimmed || `${this.quickChatDirs()[0]}/${new Date().toISOString().slice(0, 10)}-${nativeId.slice(-6)}`;
    const base = agentOptions[params.agentId] ?? { options: [], commands: [] };
    const options = structuredClone(base.options).map((option) => {
      const value = params.options[option.id];
      return value ? { ...option, currentValue: value } : option;
    });
    const text = params.content.find((block) => block.type === "text");
    const title = text?.type === "text" ? text.text.split("\n")[0]!.slice(0, 60) : "New thread";
    const model = options.find((o) => o.category === "model");
    const launch = agent.kind === "acp" ? "acp" : agent.kind === "codex" ? "app-server" : "-p --input-format stream-json --output-format stream-json --verbose";
    const thread: MockThread = {
      summary: {
        id,
        agentId: params.agentId,
        nativeId,
        title,
        preview: null,
        cwd,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        source: "verre",
        origin: "verre",
        status: "running",
        unseenFailureId: null,
        openQuestion: false,
        live: true,
        resumable: true,
        parent: null,
        childCount: 0,
        model: model?.currentValue ?? null,
        archived: false,
        internal: false,
        pinned: false,
      },
      items: [],
      options,
      commands: base.commands,
      usage: { lastTurn: null, total: null, rateLimits: [] },
      raw: [{ ts: Date.now(), direction: "spawn", text: `"${agent.path}" ${launch}   (cwd ${cwd}; env overrides: none)` }],
    };
    this.threads.set(id, thread);
    this.opened.add(id);
    if (trimmed && !this.projects.some((p) => p.path === trimmed)) this.handlers["projects.add"]({ path: trimmed });
    this.refreshProjectCounts();
    this.emit({ event: "threads.upserted", data: { threads: [thread.summary] } });
    this.emit({ event: "projects.updated", data: { projects: this.projects } });
    setTimeout(() => void this.runTurn(thread, params.content), 50);
    return { thread: thread.summary };
  }

  private respond(params: Params<"threads.respond">): Result<"threads.respond"> {
    const thread = this.thread(params.threadId);
    const run = this.runs.get(params.threadId);
    const request = thread.items.find(
      (item): item is ItemOf<"request"> => item.type === "request" && item.requestId === params.requestId,
    );
    if (!request) throw new RpcFailure("not_found", "No such request");
    this.raw(thread, "sent", JSON.stringify({ requestId: params.requestId, result: params.resolution }));
    if (run?.resolveRequest && params.resolution.type === "selected") {
      run.resolveRequest(params.resolution.optionId);
      return {};
    }
    this.updateItem(thread, { ...request, resolution: params.resolution });
    const turnId = request.turnId ?? "t";
    const resolution = params.resolution;
    const rejected = resolution.type === "cancelled" || (resolution.type === "selected" && resolution.optionId.startsWith("reject"));
    const reply = rejected
      ? (thread.replies?.rejected ?? "Understood, I left everything as it was.")
      : resolution.type === "answered"
        ? `Thanks. Going with ${Object.values(resolution.answers).flat().join(", ") || "your answers"}.`
        : (thread.replies?.approved ?? "Done. The folders are gone and the release build finished in 1m 42s.");
    if (!rejected && request.callId) {
      const call = thread.items.find((item): item is ItemOf<"tool_call"> => item.type === "tool_call" && item.callId === request.callId);
      if (call) this.updateItem(thread, { ...call, status: "completed" });
    }
    this.addItem(thread, { ...this.base(thread, turnId), type: "agent_message", text: reply, streaming: false });
    this.addItem(thread, { ...this.base(thread, turnId), type: "turn_end", stopReason: "end_turn", usage: null, durationMs: 4200, run: { model: null, effort: null, thinkingMs: null } });
    this.updateSummary(thread, { status: "idle", openQuestion: false });
    this.emit({ event: "thread.completed", data: { thread: thread.summary } });
    this.runQueued(thread);
    return {};
  }

  private search(params: Params<"search.threads">): Result<"search.threads"> {
    const query = params.query.trim().toLowerCase();
    if (!query) return { hits: [] };
    const hits: Result<"search.threads">["hits"] = [];
    const hidden = new Set(this.projects.filter((p) => p.hidden).map((p) => p.path));
    for (const thread of this.threads.values()) {
      if (!params.includeHidden && thread.summary.cwd && hidden.has(thread.summary.cwd)) continue;
      if (!params.includeInternal && thread.summary.internal) continue;
      const sources = [
        { text: thread.summary.title, itemId: undefined as string | undefined },
        ...thread.items.filter((item) => item.type === "user_message" || item.type === "agent_message").map((item) => ({ text: textOf(item), itemId: item.id })),
      ];
      for (const { text: source, itemId } of sources) {
        const index = source.toLowerCase().indexOf(query);
        if (index < 0) continue;
        const from = Math.max(0, index - 40);
        const snippet = `${from > 0 ? "…" : ""}${escapeHtml(source.slice(from, index))}<mark>${escapeHtml(source.slice(index, index + query.length))}</mark>${escapeHtml(source.slice(index + query.length, index + query.length + 60))}`;
        hits.push({ thread: thread.summary, snippet, ...(itemId ? { itemId } : {}) });
        break;
      }
    }
    hits.sort((a, b) => Number(a.thread.archived) - Number(b.thread.archived) || b.thread.updatedAt - a.thread.updatedAt);
    return { hits: hits.slice(0, params.limit ?? 20) };
  }

  /** What is directly inside a folder; folders of the sample projects end in a slash. */
  private names(folder: string): string[] {
    const project = projectOf(folder);
    const inside = folder.slice(`${HOME}/Projects/${project}`.length + 1);
    const found = Object.keys(projectFiles[project] ?? {}).flatMap((path) => {
      const rest = inside ? (path.startsWith(`${inside}/`) ? path.slice(inside.length + 1) : null) : path;
      return rest === null ? [] : [rest.includes("/") ? `${rest.split("/", 1)[0]}/` : rest];
    });
    return found.length > 0 ? [...new Set(found)] : (fileTree[folder] ?? []);
  }

  private list(params: Params<"fs.list">): Result<"fs.list"> {
    const path = params.path?.replace(/(?<=.)\/$/, "") || HOME;
    const entries = this.names(path)
      .map((name) => ({ name: name.replace(/\/$/, ""), path: `${path === "/" ? "" : path}/${name.replace(/\/$/, "")}`, isDir: name.endsWith("/") || !/\.\w+$/.test(name) || name.startsWith(".") }))
      .sort((a, b) => Number(b.isDir) - Number(a.isDir) || a.name.localeCompare(b.name));
    return { path, parent: path === "/" ? null : path.slice(0, path.lastIndexOf("/")) || "/", entries };
  }

  private find(params: Params<"fs.find">): Result<"fs.find"> {
    const query = params.query.toLowerCase();
    const scored = Object.keys(filesOf(params.cwd))
      .map((path) => {
        const lower = path.toLowerCase();
        let position = 0;
        for (const char of query) {
          position = lower.indexOf(char, position);
          if (position < 0) return null;
          position += 1;
        }
        const name = lower.split("/").at(-1)!;
        return { path, score: (name.includes(query) ? 0 : 10) + path.length / 100 };
      })
      .filter((entry): entry is { path: string; score: number } => entry !== null)
      .sort((a, b) => a.score - b.score);
    return { paths: scored.slice(0, params.limit ?? 20).map((entry) => entry.path) };
  }

  private handlers: { [M in Method]: (params: Params<M>) => Result<M> | Promise<Result<M>> } = {
    "app.hello": () => ({
      version,
      protocolVersion: 1,
      platform: "macos",
      hostname: (this.hostId && HOST_NAMES[this.hostId]) ?? `${USER}-macbook`,
      homeDir: HOME,
      dataDir: `${HOME}/.agy-ui`,
      manageHost: !this.remoteClient || this.hostId !== null || remoteParam === "manage",
      builtinAgentIds: this.agents.map((agent) => agent.id),
      quickChatDirs: this.quickChatDirs(),
      remoteClient: this.remoteClient,
      selfUpdate: true,
    }),
    "agents.list": () => ({ agents: this.agents }),
    "agents.refresh": () => {
      this.emit({ event: "agents.updated", data: { agents: this.agents } });
      return { agents: this.agents };
    },
    "agents.refreshLimits": async ({ agentId }) => {
      await sleep(600);
      const agent = this.agents.find((known) => known.id === agentId);
      if (!agent) throw new RpcFailure("not_found", "Unknown agent");
      agent.rateLimitsUpdatedAt = Date.now();
      return agent;
    },
    "agents.authenticate": async (params) => {
      this.desktopOnly();
      await sleep(1200);
      const agent = this.agents.find((a) => a.id === params.agentId);
      if (!agent) throw new RpcFailure("not_found", "Unknown agent");
      if (params.methodId === "device-code") {
        setTimeout(() => {
          agent.auth = { ...agent.auth, state: "ok", account: "alex@example.com" };
          this.emit({ event: "agents.updated", data: { agents: this.agents } });
        }, 6000);
        return { message: "Open the link on any device and enter the code.", url: "https://accounts.example.com/device", code: "WDJB-MJHT" };
      }
      agent.auth = { ...agent.auth, state: "ok", account: "alex@example.com" };
      this.emit({ event: "agents.updated", data: { agents: this.agents } });
      return { message: null, url: null, code: null };
    },
    "agents.options": (params) => {
      const options = agentOptions[params.agentId];
      if (!options) throw new RpcFailure("agent_unavailable", "This agent is not available");
      if (failingOptions === params.agentId) {
        throw new RpcFailure("agent_unavailable", "Codex did not report all of its settings: config/read timed out");
      }
      if (SESSION_OPTIONS.has(params.agentId) && !this.prepared.has(params.agentId)) {
        if (!params.prepare) return { options: [], commands: [], needsSession: true, modelEfforts: {} };
        this.prepared.add(params.agentId);
      }
      return { ...withSelection(options, params.selected ?? {}), needsSession: false, modelEfforts: {} };
    },
    "agents.mentions": (params) => {
      const agent = this.agents.find((entry) => entry.id === params.agentId);
      if (!agent?.capabilities.mentionTargets) return { targets: [] };
      return {
        targets: [
          { kind: "skill", name: "review-agent", description: "Find actionable bugs in code changes", insert: "$review-agent" },
          { kind: "skill", name: "pdf:pdf", description: "Read, create, render, and verify PDF files", insert: "$pdf:pdf" },
          { kind: "skill", name: "skill-creator", description: "Create or update a skill", insert: "$skill-creator" },
          { kind: "skill", name: "openai-docs", description: "Codex and ChatGPT Work Q&A", insert: "$openai-docs" },
        ],
      };
    },    "projects.list": () => ({ projects: this.projects }),
    "projects.add": (params) => {
      this.desktopOnly();
      const existing = this.projects.find((p) => p.path.toLowerCase() === params.path.toLowerCase());
      if (existing) return existing;
      const name = params.path.split(/[\\/]/).filter(Boolean).at(-1) ?? params.path;
      const project: Project = { path: params.path, name, exists: true, pinned: false, hidden: false, added: true, threadCount: 0, lastActivityAt: Date.now(), rootThreadCount: 0, lastRootActivityAt: null };
      this.projects.push(project);
      this.emit({ event: "projects.updated", data: { projects: this.projects } });
      return project;
    },
    "projects.remove": (params) => {
      const index = this.projects.findIndex((p) => p.path === params.path);
      if (index < 0) throw new RpcFailure("not_found", "Unknown project");
      if ([...this.threads.values()].some((t) => t.summary.cwd === params.path)) return {};
      this.projects.splice(index, 1);
      this.emit({ event: "projects.updated", data: { projects: this.projects } });
      return {};
    },
    "projects.update": (params) => {
      const project = this.projects.find((p) => p.path === params.path);
      if (!project) throw new RpcFailure("not_found", "Unknown project");
      if (params.name !== undefined) project.name = params.name;
      if (params.pinned !== undefined) project.pinned = params.pinned;
      if (params.hidden !== undefined) project.hidden = params.hidden;
      this.emit({ event: "projects.updated", data: { projects: this.projects } });
      return project;
    },
    "threads.active": () => ({
      threads: [...this.threads.values()].map((thread) => thread.summary).filter((thread) =>
        !thread.parent && (thread.status === "running" || thread.status === "awaiting_input" ||
          (thread.status === "error" && !!thread.unseenFailureId) || thread.openQuestion)),
      nextCursor: null,
    }),
    "threads.list": (params) => {
      let list = [...this.threads.values()].map((t) => t.summary);
      if (params.projectPath) list = list.filter((t) => t.cwd === params.projectPath);
      if (params.agentIds?.length) list = list.filter((t) => params.agentIds!.includes(t.agentId));
      if (params.sources?.length) list = list.filter((t) => params.sources!.includes(t.source));
      if (params.parentId) list = list.filter((t) => t.parent?.threadId === params.parentId);
      else if (!params.includeChildren) list = list.filter((t) => !t.parent);
      if (!params.includeArchived) list = list.filter((t) => !t.archived);
      if (!params.includeInternal) list = list.filter((t) => !t.internal);
      list.sort((a, b) => b.updatedAt - a.updatedAt);
      const offset = params.cursor ? Number(params.cursor) : 0;
      const limit = params.limit ?? 200;
      return { threads: list.slice(offset, offset + limit), nextCursor: offset + limit < list.length ? String(offset + limit) : null };
    },
    "threads.open": (params) => {
      const thread = this.thread(params.threadId);
      this.opened.add(params.threadId);
      const items = thread.items.slice(-(params.limit ?? 200));
      return {
        thread: thread.summary,
        items: params.collapsed ? items.map(collapse) : items,
        hasMore: thread.items.length > items.length,
        seq: this.seq.get(params.threadId) ?? 0,
        options: thread.options,
        commands: thread.commands,
        usage: thread.usage,
        queue: this.queueOf(params.threadId),
        sideAnswers: this.sideAnswers.get(params.threadId) ?? [],
      };
    },
    "threads.close": (params) => {
      this.opened.delete(params.threadId);
      return {};
    },
    "threads.items": (params) => {
      const older = this.thread(params.threadId).items.filter((item) => item.ordinal < params.before);
      if (params.after !== undefined) {
        const newer = older.filter((item) => item.ordinal > params.after!);
        const items = newer.slice(0, params.limit ?? 200);
        return { items: params.collapsed ? items.map(collapse) : items, hasMore: newer.length > items.length };
      }
      const items = older.slice(-(params.limit ?? 200));
      return { items: params.collapsed ? items.map(collapse) : items, hasMore: older.length > items.length };
    },
    "threads.item": (params) => {
      const item = this.thread(params.threadId).items.find((entry) => entry.id === params.itemId);
      if (!item) throw new RpcFailure("not_found", "This item is no longer in the thread");
      return { item };
    },
    "threads.find": (params) => {
      const query = params.query.toLowerCase();
      if (!query.trim()) return { matches: [] };
      const matches = this.thread(params.threadId).items.flatMap((item) => {
        if (item.type !== "user_message" && item.type !== "agent_message") return [];
        const count = textOf(item).toLowerCase().split(query).length - 1;
        return count > 0 ? [{ itemId: item.id, ordinal: item.ordinal, count }] : [];
      });
      return { matches };
    },
    "threads.turns": (params) => {
      const turns: { itemId: string; ordinal: number; prompt: string; reply: string | null }[] = [];
      for (const item of this.thread(params.threadId).items) {
        if (item.type === "user_message") {
          turns.push({ itemId: item.id, ordinal: item.ordinal, prompt: textOf(item).slice(0, 160), reply: null });
        } else if (item.type === "agent_message" && turns.length) {
          turns[turns.length - 1]!.reply = textOf(item).slice(0, 160);
        }
      }
      return { turns };
    },
    "threads.start": async (params) => {
      const content = await resolve(params.content);
      await this.starting(params.clientMessageId);
      return this.startThread({ ...params, content });
    },
    "threads.cancelSend": ({ clientMessageId }) => {
      const cancel = this.sending.get(clientMessageId);
      cancel?.();
      return { cancelled: !!cancel };
    },
    "threads.send": async (params) => {
      const content = await resolve(params.content);
      await this.starting(params.clientMessageId);
      const thread = this.thread(params.threadId);
      if (!params.force && new URLSearchParams(location.search).has("elsewhere")) throw new RpcFailure("open_elsewhere", "This conversation is still loaded in another agy");
      if (!thread.summary.resumable) throw new RpcFailure("not_resumable", "This session is read-only history");
      if (this.runs.has(params.threadId) || thread.summary.status === "awaiting_input") {
        this.setQueue(params.threadId, [...this.queueOf(params.threadId), { id: `queued-${++this.counter}`, content }]);
        return {};
      }
      setTimeout(() => void (thread.summary.status === "running" ? this.steer(thread, content) : this.runTurn(thread, content)), 10);
      return {};
    },
    "threads.cancelQueued": ({ threadId, queueId }) => {
      const queue = this.queueOf(threadId);
      const cancelled = queue.find(({ id }) => id === queueId) ?? null;
      if (cancelled) this.setQueue(threadId, queue.filter((message) => message !== cancelled));
      return { cancelled };
    },
    "threads.fork": (params) => {
      const source = this.thread(params.threadId);
      const nativeId = `${Date.now().toString(36)}-fork`;
      const end = params.turnId ? source.items.findLastIndex((item) => item.turnId === params.turnId) + 1 : source.items.length;
      const fork = structuredClone(source);
      fork.items = fork.items.slice(0, end || source.items.length);
      Object.assign(fork.summary, { id: `${source.summary.agentId}:${nativeId}`, nativeId, status: "idle", live: false, childCount: 0, pinned: false, createdAt: Date.now(), updatedAt: Date.now() });
      this.threads.set(fork.summary.id, fork);
      this.refreshProjectCounts();
      this.emit({ event: "threads.upserted", data: { threads: [fork.summary] } });
      return { thread: fork.summary };
    },
    "threads.interrupt": (params) => {
      const run = this.runs.get(params.threadId);
      const thread = this.thread(params.threadId);
      if (run) {
        run.cancelled = true;
        run.resolveRequest?.("reject");
      } else if (thread.summary.status === "running" || thread.summary.status === "awaiting_input") {
        for (const item of thread.items) {
          if (item.type === "tool_call" && (item.status === "in_progress" || item.status === "pending")) this.updateItem(thread, { ...item, status: "cancelled" });
          if (item.type === "request" && !item.resolution) this.updateItem(thread, { ...item, resolution: { type: "cancelled" } });
        }
        const last = thread.items.at(-1)!;
        this.endTurn(thread, last.turnId ?? "t", "cancelled", Date.now() - (last.ts ?? Date.now()));
      }
      return {};
    },
    "threads.setOption": (params) => {
      const thread = this.thread(params.threadId);
      thread.options = thread.options.map((o) => (o.id === params.optionId ? { ...o, currentValue: params.value } : o));
      this.threadEvent(params.threadId, { type: "options", options: thread.options });
      return { options: thread.options };
    },
    "threads.respond": (params) => this.respond(params),
    "threads.acknowledgeFailure": (params) => {
      const thread = this.thread(params.threadId);
      if (thread.summary.status === "error" && thread.summary.unseenFailureId === params.failureId) {
        thread.summary = { ...thread.summary, unseenFailureId: null };
        this.emit({ event: "threads.upserted", data: { threads: [thread.summary] } });
      }
      return { thread: thread.summary };
    },
    "threads.update": (params) => {
      const thread = this.thread(params.threadId);
      if (params.title !== undefined) thread.summary.title = params.title;
      if (params.archived !== undefined) thread.summary.archived = params.archived;
      if (params.pinned !== undefined) thread.summary.pinned = params.pinned;
      this.threadEvent(params.threadId, { type: "summary", thread: thread.summary });
      this.emit({ event: "threads.upserted", data: { threads: [thread.summary] } });
      return { thread: thread.summary };
    },
    "projects.archiveThreads": (params) => {
      const threads = [...this.threads.values()].filter(({ summary }) =>
        (!params.threadIds || params.threadIds.includes(summary.id)) && summary.cwd === params.path && !summary.live &&
        (summary.status === "idle" || summary.status === "error") &&
        !summary.archived && !summary.pinned && !summary.parent && !summary.internal,
      );
      for (const thread of threads) this.updateSummary(thread, { archived: true });
      return { failures: {}, archivedCount: threads.length, archivedThreadIds: threads.map(({ summary }) => summary.id) };
    },
    "threads.attach": async ({ threadId }) => {
      await this.starting(threadId);
      const thread = this.thread(threadId);
      if (thread.summary.archived) throw new RpcFailure("bad_request", "Unarchive the thread before resuming it");
      if (!thread.summary.resumable) throw new RpcFailure("not_resumable", "This session is read-only history");
      if (!thread.summary.live) this.updateSummary(thread, { live: true });
      return {};
    },
    "threads.detach": (params) => {
      this.updateSummary(this.thread(params.threadId), { live: false });
      return {};
    },
    "threads.deletePreview": ({ threadId }) => [...this.threads.values()]
      .filter(({ summary }) => summary.parent?.threadId === threadId && summary.parent.confidence === "exact" &&
        summary.internal && summary.agentId === this.thread(threadId).summary.agentId)
      .map(({ summary }) => summary.id).sort(),
    "threads.delete": (params) => {
      this.thread(params.threadId);
      if (this.runs.has(params.threadId)) throw new RpcFailure("busy", "Wait for the current turn to finish");
      const threadIds = [...params.childIds, params.threadId];
      for (const id of threadIds) this.threads.delete(id);
      this.emit({ event: "threads.removed", data: { threadIds } });
      return {};
    },
    "threads.raw": (params) => ({ entries: this.thread(params.threadId).raw.slice(-(params.limit ?? 2000)) }),
    "threads.rollback": (params) => {
      const thread = this.thread(params.threadId);
      if (this.runs.has(params.threadId)) throw new RpcFailure("busy", "A turn is already running");
      if (thread.items.findLast((item) => item.type === "user_message")?.id !== params.lastSeenUserMessageId)
        throw new RpcFailure("bad_request", "The conversation changed. Reopen the message and try again");
      const index = thread.items.findIndex((item) => item.turnId === params.beforeTurnId);
      if (index < 0) throw new RpcFailure("not_found", "No such turn");
      thread.items = thread.items.slice(0, index);
      this.updateSummary(thread, {});
      return this.handlers["threads.open"]({ threadId: params.threadId, limit: 200 }) as Result<"threads.open">;
    },
    "threads.sideQuestion": async ({ threadId, question, chat }) => {
      const answer = `${DEMO_NOTE} In the app, \`agy\` answers a side question from what the conversation already holds:\n\n- the main conversation never sees the question or the answer\n- work that is running is not interrupted`;
      const key = `${threadId}:${chat}`;
      this.sideStops.delete(key);
      const words = answer.split(" ");
      for (let count = chat ? 0 : words.length; count <= words.length; count += 1) {
        if (this.sideStops.has(key)) throw new RpcFailure("cancelled", "The side question was stopped");
        if (chat) this.emit({ event: "thread.side", data: { threadId, chat, answer: words.slice(0, count).join(" "), step: null } });
        await new Promise((resolve) => setTimeout(resolve, count === 0 ? 900 : 30));
      }
      const side: SideAnswer = { id: `side-${Date.now()}`, ts: Date.now(), question, answer, ...(chat ? { chat } : {}) };
      const answers = [...(this.sideAnswers.get(threadId) ?? []), side];
      this.sideAnswers.set(threadId, answers);
      this.threadEvent(threadId, { type: "side_answers", answers });
      return side;
    },
    "threads.stopSideQuestion": ({ threadId, chat }) => {
      this.sideStops.add(`${threadId}:${chat}`);
      return {};
    },
    "threads.clearSideAnswers": ({ threadId, chat }) => {
      if (chat) this.sideStops.add(`${threadId}:${chat}`);
      const answers = (this.sideAnswers.get(threadId) ?? []).filter((answer) => chat && sideChatOf(answer) !== chat);
      this.sideAnswers.set(threadId, answers);
      this.threadEvent(threadId, { type: "side_answers", answers });
      return {};
    },
    "swarm.list": () => ({ swarms: this.swarms.map(summaryOf).sort((a, b) => b.updatedAt - a.updatedAt) }),
    "swarm.get": ({ sessionId, afterSeq, limit }) => {
      const swarm = this.swarm(sessionId);
      if (swarm) return readBoard(swarm, afterSeq, limit);
      return {
        exists: false,
        sessionId,
        swarmId: null,
        title: null,
        backend: null,
        createdAt: null,
        updatedAt: 0,
        goal: null,
        groups: [],
        rawPlan: null,
        members: [],
        messages: [],
        lastSeq: 0,
        totalMessages: 0,
        artifacts: [],
      };
    },
    "swarm.readArtifact": ({ sessionId, relPath }) => {
      const swarm = this.swarm(sessionId);
      const found = swarm && readArtifact(swarm, relPath);
      if (!found) throw new RpcFailure("not_found", "Artifact not found");
      return found;
    },
    "swarm.watch": ({ sessionId }) => {
      clearInterval(this.swarmTimer);
      const swarm = sessionId ? this.swarm(sessionId) : undefined;
      if (swarm?.upcoming.length) {
        this.swarmTimer = setInterval(() => {
          if (!postNext(swarm)) return clearInterval(this.swarmTimer);
          const { board } = swarm;
          this.emit({ event: "swarm.updated", data: { sessionId: board.sessionId, lastSeq: board.lastSeq, updatedAt: board.updatedAt } });
        }, SWARM_POST_MS);
      }
      return {};
    },
    "threads.backgroundTasks": ({ threadId }) => {
      const { summary } = this.thread(threadId);
      if (summary.agentId !== "antigravity" || summary.status !== "running") return { tasks: [], workingChildren: [] };
      const now = Date.now();
      return {
        tasks: [
          { id: "task-2", title: "Watch the tests", kind: "command", status: "running", command: "pnpm test --watch", startedAt: now - 9 * 60_000, endedAt: null, output: "Tests  249 passed (249)\nWaiting for file changes..." },
          { id: "task-1", title: "pnpm install", kind: "command", status: "done", command: "pnpm install", startedAt: now - 14 * 60_000, endedAt: now - 13 * 60_000, output: "Done in 41.2s" },
        ],
        workingChildren: [],
      };
    },
    "terminal.open": ({ cwd }) => {
      this.desktopOnly();
      const id = `terminal-${++this.counter}`;
      const read = {
        list: (path: string) => this.names(path),
        file: fileText,
        changes: () => (projectChanges[projectOf(cwd)] ? gitStatusShort(cwd) || "nothing to commit, working tree clean" : "fatal: not a git repository (or any of the parent directories): .git"),
      };
      const shell = new MockShell(cwd, read, (text) => this.emit({ event: "terminal.output", data: { id, data: btoa(String.fromCharCode(...new TextEncoder().encode(text))) } }));
      this.terminals.set(id, shell);
      setTimeout(() => shell.start(), 50);
      return { id, shell: "zsh" };
    },
    "terminal.write": ({ id, data }) => {
      const shell = this.terminals.get(id);
      if (!shell) throw new RpcFailure("not_found", "No such terminal");
      shell.write(data);
      return {};
    },
    "terminal.resize": () => ({}),
    "terminal.close": ({ id }) => {
      if (this.terminals.delete(id)) this.emit({ event: "terminal.exit", data: { id, code: 0 } });
      return {};
    },
    "threads.rewindFiles": (params) => {
      const thread = this.thread(params.threadId);
      if (!thread.items.some((item) => item.id === params.userMessageId && item.type === "user_message"))
        return { canRewind: false, dryRun: params.dryRun, error: "No file checkpoint for this message", filesChanged: [], insertions: null, deletions: null, skippedLinks: 0 };
      return {
        canRewind: true,
        dryRun: params.dryRun,
        error: null,
        filesChanged: (projectChanges[projectOf(thread.summary.cwd ?? "")] ?? []).slice(0, 2).map((file) => file.path),
        insertions: 3,
        deletions: 14,
        skippedLinks: 0,
      };
    },
    "search.threads": (params) => this.search(params),
    "fs.list": (params) => this.list(params),
    "fs.find": (params) => this.find(params),
    "workspace.gitStatus": ({ cwd }) => {
      const changes = projectChanges[projectOf(cwd)];
      if (!changes) return { isRepo: false, root: null, branch: null, dirty: false, files: [] };
      const files = changes.map((change) => ({
        path: change.path,
        status: change.status,
        ...(change.before === null ? { additions: null, deletions: null } : changeStats(cwd, change)),
      }));
      return { isRepo: true, root: cwd, branch: "main", dirty: files.length > 0, files };
    },
    "workspace.gitDiff": ({ cwd, path }) => {
      const change = projectChanges[projectOf(cwd)]?.find((entry) => entry.path === path);
      if (!change) throw new RpcFailure("not_found", "No such file in the working tree");
      return { path, oldText: change.before, newText: filesOf(cwd)[path] ?? "", diff: null, binary: false, truncated: false };
    },
    "workspace.readFile": (params) => {
      const path = params.path.replace(/\\/g, "/");
      const resolvedPath = path.startsWith("/") || !params.cwd ? path : `${params.cwd}/${path}`;
      if (/\.(?:png|jpe?g|gif|webp)$/i.test(path)) {
        const base64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
        return { path, resolvedPath, sizeBytes: 68, content: { kind: "image", mimeType: "image/png", base64 } };
      }
      if (/\.pdf$/i.test(path)) {
        return { path, resolvedPath, sizeBytes: 4096, content: { kind: "pdf" } };
      }
      if (/\.svg$/i.test(path)) {
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="80" viewBox="0 0 160 80"><rect width="160" height="80" rx="12" fill="#2563eb"/><text x="80" y="46" text-anchor="middle" fill="#fff" font-family="sans-serif" font-size="18">AgyUI SVG</text></svg>';
        return { path, resolvedPath, sizeBytes: svg.length, content: { kind: "text", text: svg, language: "xml", truncated: false } };
      }
      if (/\.(?:bin|woff2?)$/i.test(path)) {
        return { path, resolvedPath, sizeBytes: 4096, content: { kind: "unsupported", reason: "Binary file" } };
      }
      const text = fileText(resolvedPath) ?? (/\.md$/i.test(path) ? projectFiles["agy-ui"]!["README.md"]! : MOCK_FILE);
      const extension = path.split(".").at(-1) ?? null;
      return { path, resolvedPath, sizeBytes: new TextEncoder().encode(text).length, content: { kind: "text", text, language: extension === "md" ? "markdown" : extension, truncated: false } };
    },
    "workspace.worktrees": (params) => {
      if (!/\/agy-ui(?:-preview-drawer)?$/.test(params.cwd)) return { isRepo: false, mainRoot: null, worktrees: [] };
      const main = params.cwd.replace(/-preview-drawer$/i, "");
      const linked = `${main}-preview-drawer`;
      return {
        isRepo: true,
        mainRoot: main,
        worktrees: [
          { path: main, branch: "main", head: "4f2c1a9", isMain: true, isCurrent: params.cwd === main, detached: false, exists: true },
          { path: linked, branch: "feat/preview-drawer", head: "9b07e3d", isMain: false, isCurrent: params.cwd === linked, detached: false, exists: true },
        ],
      };
    },
    "workspace.openExternal": (params) => {
      this.desktopOnly();
      console.info("[mock] workspace.openExternal", JSON.stringify(params));
      return {};
    },
    "app.ping": () => ({}),
    "app.notify": () => ({}),
    "app.setBadge": () => ({}),
    "app.presence": () => ({}),
    "push.status": () => ({ available: false, publicKey: null, subscribed: false }),
    "push.subscribe": () => ({ available: false, publicKey: null, subscribed: false }),
    "push.unsubscribe": () => ({ available: false, publicKey: null, subscribed: false }),
    "app.checkUpdate": () => {
      const available = updateOffered;
      return {
        currentVersion: version,
        latestVersion: available ? NEXT_VERSION : null,
        available,
        canAutoInstall: available,
        releaseUrl: null,
        notes: null,
        publishedAt: null,
        waiting: available && sessionStorage.getItem(UPDATE_KEY) !== null,
      };
    },
    "app.installUpdate": ({ force }) => {
      if (sessionStorage.getItem(UPDATE_KEY)) {
        if (!force) throw new RpcFailure("background_work", "Active sessions or background processes are still running");
        this.updateProgress("restarting");
        return { restarting: true, openedExternal: false };
      }
      for (let step = 1; step <= 5; step++) setTimeout(() => this.updateProgress("downloading", step / 5), step * 120);
      setTimeout(() => {
        sessionStorage.setItem(UPDATE_KEY, "waiting");
        this.updateProgress("waiting");
      }, 900);
      return { restarting: true, openedExternal: false };
    },
    "settings.get": () => this.settings,
    "settings.update": (params) => {
      if (this.hostId === null && remoteParam !== "manage") this.desktopOnly();
      this.settings = mergePatch(this.settings, params.patch) as typeof this.settings;
      return this.settings;
    },
    "prefs.get": () => ({ prefs: (this.prefs ?? null) as never }),
    "prefs.set": (params) => {
      this.prefs = params.prefs;
      return {};
    },
    "remote.status": () => this.remote,
    "remote.set": (params) => {
      this.desktopOnly();
      this.remote.enabled = params.enabled;
      const dns = this.remote.tailscale.dnsName;
      this.remote.tailscale.serveUrl = params.enabled && params.tailscaleServe && dns ? `https://${dns}:8443` : null;
      this.remote.externalUrl = params.enabled && params.externalUrl ? new URL(params.externalUrl).origin : null;
      const lanAddress = params.lanAddress ?? this.remote.lanInterfaces[0]?.address ?? "192.168.1.23";
      this.remote.lanUrl = params.enabled && params.lan ? `http://${lanAddress}:${this.remote.port}` : null;
      this.remote.resumeError = null;
      this.remote.pairingExpiresAt = null;
      this.emit({ event: "remote.updated", data: { status: this.remote } });
      return this.remote;
    },
    "remote.createPairing": (params) => {
      this.desktopOnly();
      const code = params.manageHost ? "503bb4019a2c7e18" : "503bb401";
      const address = this.remote.externalUrl ?? this.remote.tailscale.serveUrl ?? this.remote.lanUrl;
      this.remote.pairingExpiresAt = Date.now() + 10 * 60_000;
      this.emit({ event: "remote.updated", data: { status: this.remote } });
      return { code, manageHost: !!params.manageHost, url: address ? `${address}/#pair=${code}` : null, expiresAt: this.remote.pairingExpiresAt };
    },
    "remote.revokeDevice": (params) => {
      this.remote.devices = this.remote.devices.filter((d) => d.id !== params.deviceId);
      this.emit({ event: "remote.updated", data: { status: this.remote } });
      return this.remote;
    },
    "hosts.list": () => ({ hosts: this.hosts }),
    "hosts.add": async (params) => {
      this.desktopOnly();
      await sleep(600);
      if (params.code.toUpperCase() === "WRONG") throw new RpcFailure("bad_request", "Invalid or expired pairing code");
      const address = new URL(params.address).origin;
      const host = { id: Math.random().toString(16).slice(2).padEnd(16, "0").slice(0, 16), name: new URL(address).hostname.split(".")[0]!, address };
      this.hosts = [...this.hosts, host];
      this.emit({ event: "hosts.updated", data: { hosts: this.hosts } });
      return host;
    },
    "hosts.rename": (params) => {
      this.hosts = this.hosts.map((host) => (host.id === params.id ? { ...host, name: params.name } : host));
      this.emit({ event: "hosts.updated", data: { hosts: this.hosts } });
      return this.hosts.find((host) => host.id === params.id)!;
    },
    "hosts.remove": (params) => {
      this.hosts = this.hosts.filter((host) => host.id !== params.id);
      this.emit({ event: "hosts.updated", data: { hosts: this.hosts } });
      return { revoked: true };
    },
    "hosts.check": () => {
      const state = hostsParam === "offline" || hostsParam === "unpaired" || hostsParam === "incompatible" ? hostsParam : "ready";
      return { state, version: state === "offline" ? null : "0.9.0", message: null };
    },
    "voice.status": () => this.voiceStatus(),
    "voice.install": (params) => {
      this.desktopOnly();
      this.voiceInstalled.add(params.modelId ?? this.settings.voice.modelId ?? "sense-voice");
      return this.voiceStatus();
    },
    "voice.uninstall": (params) => {
      this.desktopOnly();
      if (params.modelId) this.voiceInstalled.delete(params.modelId);
      else this.voiceInstalled.clear();
      return this.voiceStatus();
    },
    "voice.transcribe": () => ({ text: "This is the demo, so nothing you said was transcribed.", durationMs: 120 }),
    "voice.cleanup": (params) => ({ text: params.text, changed: false }),
    "voice.warmup": () => ({}),
    "storage.status": () => this.storageStatus(),
    "storage.set": (params) => this.setStorage(params),
    "storage.clearDiagnostics": () => {
      this.desktopOnly();
      this.diagnosticsCleared = true;
      return this.storageStatus();
    },
  };
}

export const mockAuth: AuthApi = {
  async session() {
    await sleep(10);
    if (new URLSearchParams(location.search).has("pair")) return null;
    return { authenticated: true, remoteClient: false };
  },
  async local() {
    return { ok: true };
  },
  async pair(code) {
    await sleep(500);
    return code.replace(/[^a-z0-9]/gi, "").toUpperCase() === "K7M4QX"
      ? { ok: true }
      : { ok: false, message: "That code is not valid or has expired." };
  },
};
