import { expect, it } from "vitest";
import type { SwarmMember, SwarmMessage } from "~/api/types";
import { boardSpan, cellCentres, cellOutline, HEX_HEIGHT, HEX_RADIUS, hiveFrame, mentionPairs, seats, waitingOn, wrapText } from "./graphModel";
import { swarmOverview } from "./overviewModel";

const message = (seq: number, agent: string, text: string, time: string | null = null): SwarmMessage => ({
  seq, agent, text, time, kind: null, requestId: null, mentions: [...text.matchAll(/@([\w-]+)/g)].map((match) => match[1]!),
});
const messages = [
  message(1, "coordinator", "@ui @core start"),
  message(2, "core", "@ui what do you need?"),
  message(3, "ui", "[done] built"),
  message(4, "coordinator", "@all wrap up"),
];
const member = (name: string, lastPost: SwarmMessage | null, patch: Partial<SwarmMember> = {}): SwarmMember => ({
  name, conversationId: name, role: name === "coordinator" ? "coordinator" : "worker", phase: "RUNNING", desiredState: "RUNNING", model: null, desiredModel: null, appliedModel: null,
  workspaceMode: null, wakeMode: "mentions", waitSince: null, lastReadSeq: null, killed: false, activity: null, brief: null, lastPost, ...patch,
});
const members = [member("coordinator", messages[3]!), member("ui", messages[2]!), member("core", messages[1]!), member("late", null)];
const overview = swarmOverview({ goal: null, groups: [{ name: "Build", status: null, owner: null, detail: null }], rawPlan: { threads: [{ tasks: ["ui", "core"] }] }, members });

it("places cells side by side without overlap", () => {
  for (const count of [1, 5, 6, 7, 18, 19]) {
    const centres = [{ x: 0, y: 0 }, ...cellCentres(count)];
    expect(centres).toHaveLength(count + 1);
    for (const [index, a] of centres.entries())
      for (const b of centres.slice(index + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(HEX_HEIGHT);
  }
});

it("draws an outline that starts at the top left corner", () => {
  expect(cellOutline({ x: 0, y: 0 }).startsWith(`M${(-HEX_RADIUS / 2).toFixed(1)} ${(-HEX_HEIGHT / 2).toFixed(1)}`)).toBe(true);
});

it("seats bees and counts the ones that do not fit", () => {
  expect([1, 5, 9, 14].map((count) => seats(count).seats.length)).toEqual([1, 5, 9, 14]);
  expect(seats(35)).toMatchObject({ hidden: 21 });
  expect(seats(4).seats.map((seat) => seat.x)).toEqual([-58, 0, 58, 0]);
  expect(seats(2).seats).toMatchObject([{ x: -42, letters: 15 }, { x: 42, letters: 15 }]);
  expect(seats(6).seats[0]!.letters).toBe(0);
});

it("wraps titles, also without spaces", () => {
  expect(wrapText("Heavyweight anchors of the plan and more", 16, 2)).toEqual(["Heavyweight", "anchors of the…"]);
  expect(wrapText("Other", 16, 2)).toEqual(["Other"]);
  expect(wrapText("空白页逃逸任务当前最重", 8, 2)).toEqual(["空白页逃", "逸任务…"]);
});

it("replays who had joined and what was done", () => {
  const at = (shown: number | null) => hiveFrame(overview, members, messages, shown);
  const present = (shown: number) => at(shown).cells.flatMap((cell) => cell.bees.filter((bee) => bee.present).map((bee) => bee.name));
  expect([0, 1, 4].map((shown) => present(shown).toSorted())).toEqual([[], ["core", "ui"], ["core", "late", "ui"]]);
  expect([0, 2, 3, null].map((shown) => at(shown).done)).toEqual([0, 0, 1, 1]);
  expect([0, 2, null].map((shown) => at(shown).current?.seq)).toEqual([undefined, 2, undefined]);
});

it("knows who waits for an answer", () => {
  expect(waitingOn(overview, members, messages.slice(0, 2))).toEqual([{ from: "core", to: "ui" }]);
  expect(waitingOn(overview, members, messages)).toEqual([]);
});

it("joins members by how often they call on each other", () => {
  const names = new Set(["coordinator", "ui", "core"]);
  expect(mentionPairs([...messages, message(5, "ui", "@coordinator @core done")], names)).toEqual([
    { a: "coordinator", b: "ui", fromA: 1, fromB: 1, count: 2 },
    { a: "coordinator", b: "core", fromA: 1, fromB: 0, count: 1 },
    { a: "core", b: "ui", fromA: 1, fromB: 1, count: 2 },
  ]);
});

it("measures the board from its first to its last dated post", () => {
  expect(boardSpan([message(1, "a", ""), message(2, "a", "", "2026-12-06 01:00:00"), message(3, "a", "", "2026-12-06 03:30:00"), message(4, "a", "")])).toBe(150 * 60_000);
  expect(boardSpan([])).toBe(0);
});
