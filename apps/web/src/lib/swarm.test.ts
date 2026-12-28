import { describe, expect, it } from "vitest";
import type { SwarmMember, SwarmMessage } from "~/api/types";
import { boardTime, filterMessages, isSwarmLive, memberState, mergeMessages, NO_FILTER, planStatus, swarmPlan } from "./swarm";

const member = (patch: Partial<SwarmMember>): SwarmMember => ({
  name: "ui", conversationId: null, role: "worker", phase: "RUNNING", desiredState: "RUNNING", model: null, desiredModel: null,
  appliedModel: null, workspaceMode: null, wakeMode: "working", waitSince: null, lastReadSeq: null, killed: false, activity: null, brief: null, lastPost: null, ...patch,
});
const message = (seq: number, agent: string, text: string, mentions: string[] = []): SwarmMessage => ({ seq, agent, text, mentions, time: null, kind: null, requestId: null });

describe("swarmPlan", () => {
  const members = [member({ name: "a" }), member({ name: "b" })];

  it("keeps the core's reading of the documented shape", () => {
    const rawPlan = { goal: "Ship", groups: [{ name: "UI", status: "done", owner: "a", detail: "Pane" }] };
    const plan = swarmPlan({ goal: "Ship", groups: [{ name: "UI", status: "done", owner: "a", detail: "Pane" }], rawPlan, members });
    expect(plan).toEqual({ goal: { title: "Ship", line: null }, groups: [{ name: "UI", status: "done", owners: ["a"], detail: "Pane" }], tasks: {} });
  });

  it("reads an object goal, member tasks and owners listed as tasks", () => {
    const rawPlan = { goal: { title: "Speed", line: "Twice as fast" }, tasks: { a: "Profile" }, threads: [{ title: "Core", goal: "Vectorise", tasks: ["a", "b", "unknown"] }] };
    const plan = swarmPlan({ goal: null, groups: [{ name: "Core", status: null, owner: null, detail: null }], rawPlan, members });
    expect(plan.goal).toEqual({ title: "Speed", line: "Twice as fast" });
    expect(plan.groups).toEqual([{ name: "Core", status: null, owners: ["a", "b"], detail: "Vectorise" }]);
    expect(plan.tasks).toEqual({ a: "Profile" });
  });

  it("reads several owners or workers", () => {
    const group = { name: "G", status: null, owner: null, detail: null };
    expect(swarmPlan({ goal: null, groups: [group], rawPlan: { threads: [{ owners: ["a", "b"] }] }, members }).groups[0]!.owners).toEqual(["a", "b"]);
    expect(swarmPlan({ goal: null, groups: [group], rawPlan: { groups: [{ workers: ["b"] }] }, members }).groups[0]!.owners).toEqual(["b"]);
  });

  it("reads groups that list members and describe themselves", () => {
    const group = { name: "G", status: null, owner: null, detail: null };
    const plan = swarmPlan({ goal: null, groups: [group], rawPlan: { groups: [{ name: "G", description: "Why", members: ["a", "b"] }] }, members });
    expect(plan.groups).toEqual([{ name: "G", status: null, owners: ["a", "b"], detail: "Why" }]);
  });

  it("splits a goal written as one text", () => {
    const goal = (text: string) => swarmPlan({ goal: text, groups: [], rawPlan: null, members }).goal;
    expect(goal("# Ship it\n\n- fast\n- small")).toEqual({ title: "Ship it", line: "- fast\n- small" });
    const sentence = "Ship the side panel with a board that follows the swarm.";
    expect(goal(`${sentence} It must open in under a hundred milliseconds and never move the conversation.`)).toEqual({
      title: sentence,
      line: "It must open in under a hundred milliseconds and never move the conversation.",
    });
  });

  it("survives a missing plan", () => {
    expect(swarmPlan({ goal: null, groups: [], rawPlan: null, members })).toEqual({ goal: null, groups: [], tasks: {} });
  });
});

it("normalises plan statuses", () => {
  expect(["done", "In Progress", "blocked", "queued", null].map(planStatus)).toEqual(["done", "in_progress", "blocked", "pending", null]);
});

it("tells a parked member from a working one that shares its phase", () => {
  expect(memberState(member({}))).toBe("working");
  expect(memberState(member({ wakeMode: "mentions" }))).toBe("waiting");
  expect(memberState(member({ wakeMode: "anything" }))).toBe("waiting");
  const activity = { running: false, text: null, issue: null, issueText: null, compacting: false, steps: 4, updatedAt: 0 };
  expect(memberState(member({ activity }))).toBe("waiting");
  expect(memberState(member({ wakeMode: "mentions", activity: { ...activity, running: true } }))).toBe("working");
  expect(memberState(member({ phase: "STOPPED" }))).toBe("stopped");
  expect(memberState(member({ phase: "KILLED", killed: true }))).toBe("killed");
});

it("does not call an abandoned swarm live", () => {
  const now = Date.now();
  expect(isSwarmLive({ activeCount: 13, updatedAt: now - 60_000 }, now)).toBe(true);
  expect(isSwarmLive({ activeCount: 13, updatedAt: now - 20 * 86_400_000 }, now)).toBe(false);
  expect(isSwarmLive({ activeCount: 0, updatedAt: now }, now)).toBe(false);
});

it("reads board times as local time", () => {
  expect(boardTime("2026-12-06 03:14:00")).toBe(new Date(2026, 11, 6, 3, 14).getTime());
  expect(boardTime("2026-12-06T03:14:00Z")).toBe(Date.UTC(2026, 11, 6, 3, 14));
  expect(boardTime("soon")).toBeNull();
});

it("merges only messages that are new", () => {
  const held = [message(1, "a", "one"), message(2, "b", "two")];
  expect(mergeMessages(held, [message(2, "b", "two"), message(3, "a", "three")]).map((entry) => entry.seq)).toEqual([1, 2, 3]);
  expect(mergeMessages(held, [message(2, "b", "two")])).toBe(held);
});

it("filters by poster, recipient and words", () => {
  const messages = [message(1, "lead", "@ui build the pane", ["ui"]), message(2, "ui", "@lead done", ["lead"]), message(3, "lead", "@all stop", ["all"])];
  const seqs = (patch: Partial<typeof NO_FILTER>) => filterMessages(messages, { ...NO_FILTER, ...patch }).map((entry) => entry.seq);
  expect(filterMessages(messages, NO_FILTER)).toBe(messages);
  expect(seqs({ from: "ui" })).toEqual([2]);
  expect(seqs({ to: "ui" })).toEqual([1, 3]);
  expect(seqs({ query: "PANE build" })).toEqual([1]);
});
