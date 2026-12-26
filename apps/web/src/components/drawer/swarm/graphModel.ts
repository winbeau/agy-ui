import type { SwarmMember, SwarmMessage } from "~/api/types";
import { boardTime } from "~/lib/swarm";
import { EVERYONE, recipientsOf } from "./boardRules";
import { isCoordinator, issueOf, type SwarmOverview, type SwarmTask, type ThreadCard } from "./overviewModel";

export interface Point {
  x: number;
  y: number;
}

/** A cell has flat edges at the top and bottom; this is the distance from its centre to a corner. */
export const HEX_RADIUS = 108;
export const HEX_HEIGHT = Math.sqrt(3) * HEX_RADIUS;
const SPACING = 1.03;

/** Steps to the six neighbours, clockwise from the top. */
const STEPS: Point[] = [
  { x: 0, y: -1 },
  { x: 1.5, y: -0.5 },
  { x: 1.5, y: 0.5 },
  { x: 0, y: 1 },
  { x: -1.5, y: 0.5 },
  { x: -1.5, y: -0.5 },
];
/** The bottom place is filled last, so few threads stand around the coordinator like a roof. */
const FIRST_RING = [0, 1, 2, 4, 5, 3];

function place({ x, y }: Point): Point {
  return { x: x * HEX_RADIUS * SPACING, y: y * HEX_HEIGHT * SPACING };
}

/** Centres for `count` cells around the coordinator's at the origin, ring by ring. */
export function cellCentres(count: number): Point[] {
  const centres: Point[] = [];
  for (let ring = 1; centres.length < count; ring += 1) {
    if (ring === 1) {
      for (const step of FIRST_RING) centres.push(place(STEPS[step]!));
      continue;
    }
    let { x, y } = { x: STEPS[0]!.x * ring, y: STEPS[0]!.y * ring };
    for (let side = 0; side < 6; side += 1) {
      const step = STEPS[(side + 2) % 6]!;
      for (let index = 0; index < ring; index += 1) {
        centres.push(place({ x, y }));
        x += step.x;
        y += step.y;
      }
    }
  }
  return centres.slice(0, count);
}

/** The outline of a cell, clockwise from its top left corner, so a part of it reads as progress. */
export function cellOutline({ x, y }: Point) {
  const half = HEX_RADIUS / 2;
  const rise = HEX_HEIGHT / 2;
  const corners = [
    [-half, -rise],
    [half, -rise],
    [HEX_RADIUS, 0],
    [half, rise],
    [-half, rise],
    [-HEX_RADIUS, 0],
  ] as const;
  return `M${corners.map(([dx, dy]) => `${(x + dx).toFixed(1)} ${(y + dy).toFixed(1)}`).join("L")}Z`;
}

export interface Seat extends Point {
  scale: number;
  /** How many letters of a name fit below it; none in a crowded cell. */
  letters: number;
}

/** How many bees fit beside each other in each row of a cell, from roomy to crowded. */
const SEATING: { rows: number[]; pitch: Point; scale: number }[] = [
  { rows: [3, 2], pitch: { x: 58, y: 55 }, scale: 1 },
  { rows: [4, 3, 2], pitch: { x: 44, y: 38 }, scale: 0.75 },
  { rows: [5, 5, 4], pitch: { x: 34, y: 32 }, scale: 0.6 },
];
/** By the size of the row; two in a row sit further apart, so that both names fit. */
const LETTERS = [0, 24, 15, 10];
const PAIR_PITCH = 84;

/** Places for `count` bees below a cell's title, relative to its centre. More than fit are only
 * counted. */
export function seats(count: number): { seats: Seat[]; hidden: number } {
  const plan = SEATING.find(({ rows }) => rows.reduce((sum, row) => sum + row, 0) >= count) ?? SEATING.at(-1)!;
  const rows: number[] = [];
  let left = count;
  for (const row of plan.rows) {
    if (left <= 0) break;
    rows.push(Math.min(row, left));
    left -= row;
  }
  const top = 16 - ((rows.length - 1) / 2) * plan.pitch.y;
  return {
    seats: rows.flatMap((size, row) =>
      Array.from({ length: size }, (_, index) => ({
        x: (index - (size - 1) / 2) * (plan.scale === 1 && size === 2 ? PAIR_PITCH : plan.pitch.x),
        y: top + row * plan.pitch.y,
        scale: plan.scale,
        letters: plan.scale === 1 ? LETTERS[size]! : 0,
      })),
    ),
    hidden: Math.max(0, left),
  };
}

/** Wide characters take the room of two. */
function widthOf(text: string) {
  let width = 0;
  for (const char of text) width += char.codePointAt(0)! > 0x2e7f ? 2 : 1;
  return width;
}

function cut(text: string, width: number) {
  if (widthOf(text) <= width) return text;
  let kept = "";
  for (const char of text) {
    if (widthOf(kept + char) > width - 1) break;
    kept += char;
  }
  return `${kept.trimEnd()}…`;
}

/** Breaks text into at most `lines` lines of `width` characters; SVG text does not wrap by itself. */
export function wrapText(text: string, width: number, lines: number): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest && out.length < lines - 1 && widthOf(rest) > width) {
    let line = "";
    for (const char of rest) {
      if (widthOf(line + char) > width) break;
      line += char;
    }
    const space = rest[line.length] === " " ? line.length : line.lastIndexOf(" ");
    if (space > 0) line = line.slice(0, space);
    out.push(line);
    rest = rest.slice(line.length).trimStart();
  }
  if (rest) out.push(cut(rest, width));
  return out;
}

export type BeeTone = "active" | "blocked" | "done" | "quiet";

export interface CellBee {
  name: string;
  tone: BeeTone;
  retired: boolean;
  /** False while a replay has not reached the member's first post or mention. */
  present: boolean;
}

export interface HiveCell {
  thread: ThreadCard;
  bees: CellBee[];
  done: number;
}

export interface HiveFrame {
  cells: HiveCell[];
  done: number;
  total: number;
  /** The post the replay stands at; null at the live end. */
  current: SwarmMessage | null;
}

const TONES: Record<SwarmTask["state"], BeeTone> = { blocked: "blocked", active: "active", done: "done", review: "quiet", queued: "quiet", stopped: "quiet" };

/** The hive after the first `shown` posts, or as it stands now when `shown` is null. A task counts
 * as done from the member's last post on. */
export function hiveFrame(overview: SwarmOverview, members: SwarmMember[], messages: SwarmMessage[], shown: number | null): HiveFrame {
  const byName = new Map(members.map((member) => [member.name, member]));
  const seen = new Set<string>();
  const past = shown === null ? messages : messages.slice(0, shown);
  const reached = past.at(-1)?.seq ?? 0;
  for (const message of shown === null ? [] : past) {
    seen.add(message.agent);
    for (const name of message.mentions.includes(EVERYONE) ? byName.keys() : message.mentions) seen.add(name);
  }
  const doneBy = (task: SwarmTask) => task.state === "done" && (shown === null || (byName.get(task.member)?.lastPost?.seq ?? Number.POSITIVE_INFINITY) <= reached);
  const cells = overview.threads.map((thread): HiveCell => ({
    thread,
    done: thread.tasks.filter(doneBy).length,
    bees: thread.tasks.map((task) => ({
      name: task.member,
      tone: shown === null ? TONES[task.state] : doneBy(task) ? "done" : "quiet",
      retired: shown === null && !!byName.get(task.member)?.killed,
      present: shown === null || seen.has(task.member),
    })),
  }));
  return { cells, done: cells.reduce((sum, cell) => sum + cell.done, 0), total: overview.tasks.length, current: shown ? (past.at(-1) ?? null) : null };
}

const ASKS = /[?？]|\b(?:could you|can you|please|ping me|waiting (?:on|for))\b/i;

/** Parked members whose last post asked a colleague something and got no post back since. */
export function waitingOn(overview: SwarmOverview, members: SwarmMember[], messages: SwarmMessage[]): { from: string; to: string }[] {
  const names = new Set(members.filter((member) => !member.killed).map((member) => member.name));
  const lastSeq = new Map<string, number>();
  for (const message of messages) lastSeq.set(message.agent, message.seq);
  const parked = new Set(overview.tasks.filter((task) => task.state === "review").map((task) => task.member));
  return members.flatMap((member) => {
    const post = member.lastPost;
    if (!post || !parked.has(member.name) || isCoordinator(member) || issueOf(member) || !ASKS.test(post.text)) return [];
    const to = recipientsOf(post.mentions, member.name, names)[0];
    return to && to !== EVERYONE && (lastSeq.get(to) ?? 0) <= post.seq ? [{ from: member.name, to }] : [];
  });
}

/** Two members and how often each called on the other. */
export interface MentionPair {
  a: string;
  b: string;
  fromA: number;
  fromB: number;
  count: number;
}

/** Who calls on whom, and how often. Posts to everyone would connect all with all, so they are left out. */
export function mentionPairs(messages: SwarmMessage[], names: ReadonlySet<string>): MentionPair[] {
  const pairs = new Map<string, MentionPair>();
  for (const { agent, mentions } of messages) {
    if (!names.has(agent)) continue;
    for (const to of recipientsOf(mentions, agent, names)) {
      if (to === EVERYONE) continue;
      const known = pairs.get(`${agent} ${to}`) ?? pairs.get(`${to} ${agent}`);
      const pair = known ?? { a: agent, b: to, fromA: 0, fromB: 0, count: 0 };
      if (!known) pairs.set(`${agent} ${to}`, pair);
      if (pair.a === agent) pair.fromA += 1;
      else pair.fromB += 1;
      pair.count += 1;
    }
  }
  return [...pairs.values()];
}

/** Time from the first to the last post that carries one. */
export function boardSpan(messages: SwarmMessage[]) {
  const first = messages.find((message) => boardTime(message.time) !== null);
  const last = messages.findLast((message) => boardTime(message.time) !== null);
  return first && last ? Math.max(0, boardTime(last.time)! - boardTime(first.time)!) : 0;
}
