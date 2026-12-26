import type { JsonValue, SwarmMember, SwarmMessage, SwarmSnapshot, SwarmSummary } from "~/api/types";

export type PlanStatus = "done" | "in_progress" | "pending" | "blocked";
export type MemberState = "working" | "waiting" | "stopped" | "killed";

export interface PlanGroup {
  name: string;
  status: PlanStatus | null;
  owners: string[];
  detail: string | null;
}

export interface SwarmGoal {
  title: string | null;
  line: string | null;
}

export interface SwarmPlan {
  goal: SwarmGoal | null;
  groups: PlanGroup[];
  /** What the coordinator assigned to each member, when the plan says so. */
  tasks: Record<string, string>;
}

type Json = JsonValue | null | undefined;

const text = (value: Json) => (typeof value === "string" && value.trim() ? value.trim() : null);
const record = (value: Json) => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, JsonValue>) : null);
const texts = (value: Json) => (Array.isArray(value) ? value.flatMap((entry) => text(entry) ?? []) : []);

export function planStatus(value: string | null | undefined): PlanStatus | null {
  const status = value?.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!status) return null;
  if (/^(done|completed?|finished|closed|success)$/.test(status)) return "done";
  if (/^(in_progress|active|working|running|review|started|ongoing)$/.test(status)) return "in_progress";
  if (/^(blocked|failed|error|stuck)$/.test(status)) return "blocked";
  return "pending";
}

/** A goal written as one text keeps its first line, or its first sentence, as the title. */
function goalOf(whole: string): SwarmGoal {
  const [first = "", ...rest] = whole.split("\n");
  const heading = first.replace(/^#+\s*/, "").trim();
  const sentence = heading.length > 100 && !rest.some((line) => line.trim()) ? /^(.{12,}?[.!?。！？])\s*(\S.*)$/.exec(heading) : null;
  if (sentence) return { title: sentence[1]!, line: sentence[2]! };
  return { title: heading, line: text(rest.join("\n")) };
}

/** Coordinators write `plan.json` freely: the goal is a string or `{title, line}`, groups are called
 * `groups` or `threads`, their text is `detail`, `goal` or `description`, and owners appear as
 * `owner`, `owners`, `workers`, `members` or a list of members under `tasks`. The core reads the
 * first spelling of each, so the raw plan fills in the rest. */
export function swarmPlan(snapshot: Pick<SwarmSnapshot, "goal" | "groups" | "rawPlan" | "members">): SwarmPlan {
  const raw = record(snapshot.rawPlan);
  const goalRecord = record(raw?.goal);
  const title = text(goalRecord?.title);
  const line = text(goalRecord?.line);
  const goal = snapshot.goal ? goalOf(snapshot.goal) : title || line ? { title, line } : null;
  const list = [raw?.groups, raw?.threads].find((value) => Array.isArray(value)) as JsonValue[] | undefined;
  const members = new Set(snapshot.members.map((member) => member.name));
  const groups = snapshot.groups.map((group, index): PlanGroup => {
    const entry = record(list?.[index]);
    const named = [texts(entry?.owners), texts(entry?.workers), texts(entry?.members), group.owner ? [group.owner] : []].find((names) => names.length > 0);
    return {
      name: group.name,
      status: planStatus(group.status),
      owners: named ?? texts(entry?.tasks).filter((name) => members.has(name)),
      detail: group.detail ?? text(entry?.goal) ?? text(entry?.description),
    };
  });
  const tasks = Object.fromEntries(Object.entries(record(raw?.tasks) ?? {}).flatMap(([name, task]) => (text(task) ? [[name, text(task)!]] : [])));
  return { goal, groups, tasks };
}

/** `phase` stays RUNNING while a member is parked. Its transcript knows better; without one, the wake
 * mode tells a waiting member apart. */
export function memberState(member: SwarmMember): MemberState {
  const phase = (member.phase ?? member.desiredState ?? "").toLowerCase();
  if (member.killed || phase === "killed") return "killed";
  if (/stop|done|finish|exit|complete/.test(phase)) return "stopped";
  if (member.activity) return member.activity.running ? "working" : "waiting";
  if (/wait|idle|park/.test(phase) || (member.wakeMode && member.wakeMode !== "working")) return "waiting";
  return "working";
}

const LIVE_WINDOW_MS = 30 * 60_000;

/** Members of an abandoned swarm keep their last recorded phase forever, so a swarm only counts as
 * running while its board still changes. */
export function isSwarmLive(swarm: Pick<SwarmSummary, "activeCount" | "updatedAt">, now: number) {
  return swarm.activeCount > 0 && now - swarm.updatedAt < LIVE_WINDOW_MS;
}

/** Board times are written in the machine's local time, without a zone. */
export function boardTime(time: string | null): number | null {
  if (!time) return null;
  const parsed = Date.parse(/^\d{4}-\d\d-\d\d \d/.test(time) ? time.replace(" ", "T") : time);
  return Number.isNaN(parsed) ? null : parsed;
}

/** Joins an incremental read to the messages already held; null when they do not follow on. */
export function mergeMessages(held: SwarmMessage[], next: SwarmMessage[]): SwarmMessage[] {
  if (next.length === 0) return held;
  const last = held.at(-1)?.seq ?? 0;
  const added = next.filter((message) => message.seq > last);
  return added.length > 0 ? [...held, ...added] : held;
}

export interface BoardFilter {
  query: string;
  from: string;
  to: string;
}

export const NO_FILTER: BoardFilter = { query: "", from: "", to: "" };

export function filterMessages(messages: SwarmMessage[], { query, from, to }: BoardFilter) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length && !from && !to) return messages;
  return messages.filter((message) => {
    if (from && message.agent !== from) return false;
    if (to && !message.mentions.some((name) => name === to || name === "all")) return false;
    const haystack = `${message.agent} ${message.text}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}
