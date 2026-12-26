import type { Item, ItemOf, ToolCall } from "~/api/types";
import type { MessageKey, Translate } from "~/i18n";
import { basename, tildePath } from "~/lib/format";

type Call = ToolCall;
/** In the order a summary names them. */
const WORK_KINDS = ["explored", "ran", "edited", "tools", "web"] as const;
type WorkKind = (typeof WORK_KINDS)[number];

const WORDS: Record<WorkKind, [one: MessageKey, many: MessageKey]> = {
  explored: ["step.explored", "step.explored"],
  ran: ["step.ranCommand", "step.ranCommands"],
  edited: ["step.editedFile", "step.editedFiles"],
  tools: ["step.usedTools", "step.usedTools"],
  web: ["step.searchedWeb", "step.searchedWeb"],
};

export function isStep(item: Item): item is ItemOf<"reasoning"> | ItemOf<"tool_call"> {
  return item.type === "reasoning" || item.type === "tool_call";
}

function workKind(call: Call): WorkKind {
  if (call.name === "search_web") return "web";
  switch (call.kind) {
    case "execute":
      return "ran";
    case "edit":
    case "delete":
    case "move":
      return "edited";
    case "read":
    case "search":
    case "think":
      return "explored";
    case "fetch":
      return "web";
    default:
      return "tools";
  }
}

/** The files a call names, from its diffs or, when its body stayed behind, from what is known of it. */
export function pathsOf(call: Call) {
  const paths = call.content.flatMap((block) =>
    block.type === "diff" ? [block.path] : block.type === "omitted" ? block.files.map((file) => file.path) : [],
  );
  return [...new Set(paths.length > 0 ? paths : call.locations.map((location) => location.path))];
}

export interface SummaryWord {
  text: string;
  failed: boolean;
}

/** What a run of steps did, one word per kind of work: "Explored, ran commands". Empty for thinking alone. */
export function summarize(items: Item[], t: Translate, locale: string): SummaryWord[] {
  const calls = new Map<WorkKind, Call[]>();
  for (const item of items) {
    if (item.type !== "tool_call") continue;
    const kind = workKind(item);
    calls.set(kind, [...(calls.get(kind) ?? []), item]);
  }
  return WORK_KINDS.flatMap((kind) => {
    const of = calls.get(kind);
    return of ? [{ kind, of }] : [];
  }).map(({ kind, of }, index) => {
    const count = kind === "edited" ? new Set(of.flatMap((call) => pathsOf(call))).size : of.length;
    const text = t(WORDS[kind][count > 1 ? 1 : 0]);
    // German nouns and participles keep the case the translation gives them.
    const lower = index > 0 && !locale.startsWith("de");
    return { text: lower ? text.charAt(0).toLocaleLowerCase(locale) + text.slice(1) : text, failed: of.some((call) => call.status === "failed") };
  });
}

export type WorkPart = { kind: "run"; items: Item[] } | { kind: "single"; item: Item };

/** Steps between two messages or notices form a run; a run of one is just that step. */
export function splitRuns(items: Item[]): WorkPart[] {
  const parts: WorkPart[] = [];
  let run: Item[] = [];
  const close = () => {
    if (run.some((item) => item.type === "tool_call") && run.length > 1) parts.push({ kind: "run", items: run });
    else parts.push(...run.map((item): WorkPart => ({ kind: "single", item })));
    run = [];
  };
  for (const item of items) {
    if (isStep(item)) run.push(item);
    else {
      close();
      parts.push({ kind: "single", item });
    }
  }
  close();
  return parts;
}

const SHELL_WRAPPER =
  /^"?(?:[^"]*[\\/])?(?:pwsh|powershell|bash|sh|zsh|cmd)(?:\.exe)?"?\s+(?:-(?:NoProfile|NoLogo|NonInteractive)\s+)*(?:-Command|-c|-lc|\/c)\s+([\s\S]+)$/i;

/** Agents often run commands through a shell wrapper; show the command the user cares about. */
export function unwrapShell(command: string) {
  const match = SHELL_WRAPPER.exec(command.trim());
  if (!match) return command;
  const inner = match[1]!.trim();
  const quote = inner[0];
  return (quote === '"' || quote === "'") && inner.endsWith(quote) && inner.length > 1 ? inner.slice(1, -1) : inner;
}

function firstLine(text: string) {
  const lines = text.split("\n").filter((line) => line.trim());
  return lines.length > 1 ? `${lines[0]} …` : (lines[0] ?? text);
}

function editKey(call: Call): MessageKey {
  if (call.kind === "delete" || /^Deleted\b/.test(call.title)) return "step.deleted";
  if (/^(Created|Added|Add)\b/.test(call.title)) return "step.created";
  if (/^Edit(ed)?\b/.test(call.title)) return "step.edited";
  const diff = call.content.find((block) => block.type === "diff");
  if (!diff) return call.name === "write_file" ? "step.created" : "step.edited";
  return diff.unified ? (/^@@ -0,0 /m.test(diff.unified) ? "step.created" : "step.edited") : diff.oldText === null ? "step.created" : "step.edited";
}

export interface StepText {
  /** The sentence around `name`; null shows the name as it is. */
  key: MessageKey | null;
  name: string;
  path?: string;
  /** Files an edit touched besides the named one. */
  more?: number;
}

/** What a step's row says. Titles arrive with or without a verb, depending on where they were recorded. */
export function stepText(call: Call, running: boolean): StepText {
  const [path, ...others] = pathsOf(call);
  switch (call.kind) {
    case "execute":
      if (/^Cancell?ed /.test(call.title)) return { key: "step.cancelled", name: firstLine(call.title.replace(/^Cancell?ed /, "")) };
      return { key: running ? "step.running" : "step.ran", name: firstLine(unwrapShell(call.title.replace(/^(Ran|Running|Run) /, ""))) };
    case "edit":
    case "delete":
      return path ? { key: editKey(call), name: basename(path), path, more: others.length } : { key: null, name: firstLine(call.title) };
    case "read": {
      const named = /^(?:Read|File|Analyz(?:ed|ing)|read_file|view_file)\s+(.+)$/.exec(call.title)?.[1];
      return named ? { key: "step.read", name: basename(path ?? named), path: path ?? undefined } : { key: null, name: firstLine(call.title) };
    }
    case "search": {
      const query = call.title === call.name ? "" : call.title.replace(/^(?:Searched|Searching|Search)(?: for)?\s+/, "");
      return query ? { key: "step.searched", name: firstLine(query) } : { key: null, name: call.title };
    }
    default:
      return { key: null, name: firstLine(isBare(call) ? toolWords(call.name!) : call.title) };
  }
}

/** Until the agent has recorded a step, its title is only the tool's name. */
export function isBare(call: Call) {
  return !!call.name && (call.title === call.name || call.title === `Run ${call.name}`);
}

/** "read_board" → "Read board". */
export function toolWords(name: string) {
  const words = name.replace(/^mcp_/, "").replace(/_+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Names a call while it runs. Titles of finished work read wrong then, so those just say it works. */
export function liveStepText(call: Call, t: Translate): string {
  if (call.status === "pending") return t("item.pending");
  if (call.status !== "in_progress") return t("step.working");
  const { key, name } = stepText(call, true);
  if (key === null) return name;
  return key === "step.running" ? t(key, { name }) : t("step.working");
}

/** The folder a command ran in, as short as a prompt: `~/…/scratch`. */
export function promptFolder(cwd: string | null | undefined, home: string | null | undefined) {
  const path = tildePath(cwd, home).replace(/\\/g, "/").replace(/(.)\/+$/, "$1");
  const segments = path.split("/");
  return segments.length > 3 ? `${segments[0]}/…/${segments.at(-1)}` : path;
}

const SWARM_HINT = "Run /swarm board (default shortcut alt+s) to open the live board.";

/** The CLI ends an answer with a hint about its own terminal screen; here a button takes its place. */
export function splitSwarmHint(text: string) {
  const trimmed = text.trimEnd();
  if (!trimmed.endsWith(SWARM_HINT)) return { text, hint: false };
  const before = trimmed.slice(0, -SWARM_HINT.length);
  return before === "" || /\n[ \t]*$/.test(before) ? { text: before.trimEnd(), hint: true } : { text, hint: false };
}
