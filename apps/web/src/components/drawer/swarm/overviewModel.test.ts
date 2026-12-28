import { describe, expect, it } from "vitest";
import type { SwarmActivity, SwarmMember, SwarmSnapshot } from "~/api/types";
import { memberSections, swarmOverview, taskState } from "./overviewModel";

const activity = (patch: Partial<SwarmActivity> = {}): SwarmActivity => ({ running: false, text: null, issue: null, issueText: null, compacting: false, steps: 1, updatedAt: 0, ...patch });
const post = (text: string, seq = 1) => ({ seq, agent: "", text, time: null, kind: null, requestId: null, mentions: [] });
const member = (name: string, patch: Partial<SwarmMember> = {}): SwarmMember => ({
  name, conversationId: name, role: name === "coordinator" ? "coordinator" : "worker", phase: patch.killed ? "KILLED" : "RUNNING", desiredState: "RUNNING", model: null, desiredModel: null,
  appliedModel: null, workspaceMode: null, wakeMode: "mentions", waitSince: null, lastReadSeq: null, killed: false, activity: activity(), brief: null, lastPost: null, ...patch,
});
const moving = member("moving", { activity: activity({ running: true, text: "Run the tests" }), brief: "@moving You own the reader." });
const stuck = member("stuck", { activity: activity({ running: true, issue: "stuck" }), lastPost: post("[done] earlier") });
const review = member("review", { lastPost: post("@coordinator Numbers are in", 9) });
const done = member("done", { lastPost: post("[done] Shipped", 7) });
const queued = member("queued");
const gone = member("gone", { killed: true, lastPost: post("Converted all notes", 3) });
const failed = member("failed", { killed: true, lastPost: post("Trying", 2), activity: activity({ issue: "error" }) });
const lead = member("coordinator", { lastPost: post("Go on") });
const all = [lead, moving, stuck, review, done, queued, gone, failed];

const board = (members: SwarmMember[], threads: [title: string, tasks: string[], status?: string][] = [], tasks = {}): Pick<SwarmSnapshot, "goal" | "groups" | "rawPlan" | "members"> => ({
  goal: null,
  groups: threads.map(([name, , status]) => ({ name, status: status ?? null, owner: null, detail: null })),
  rawPlan: threads.length ? { goal: { title: "Win", line: "By a lot" }, threads: threads.map(([title, names]) => ({ title, goal: `Why ${title}`, tasks: names })), tasks } : null,
  members,
});

it("reads a task's state from its member", () => {
  expect(all.slice(1).map((entry) => taskState(entry))).toEqual(["active", "blocked", "review", "done", "queued", "done", "stopped"]);
  expect(taskState(member("never", { killed: true }))).toBe("stopped");
});

describe("swarmOverview", () => {
  it("counts tasks and puts trouble first", () => {
    const model = swarmOverview(board(all));
    expect(model.counts).toEqual({ blocked: 1, active: 1, review: 1, queued: 1, stopped: 1, done: 2 });
    expect(model.running.map((task) => task.member)).toEqual(["stuck", "moving", "review"]);
    expect(model.running.map((task) => task.note)).toEqual(["earlier", "Run the tests", "Numbers are in"]);
    expect(model.tasks.some((task) => task.compacting)).toBe(false);
  });

  it("titles a task by the plan, then the brief, then the name", () => {
    const titles = swarmOverview(board([moving, review, queued], [["A", ["review"]]], { review: "Measure (x2) everything." })).tasks.map((task) => task.title);
    expect(titles).toEqual(["Reader", "Measure everything", "queued"]);
  });

  it("orders threads by urgency and keeps the rest under Other", () => {
    const model = swarmOverview(board(all, [["Finished", ["done", "gone"]], ["Slow", ["queued"]], ["Broken", ["stuck", "failed"]], ["Checked", ["review"]]]));
    expect(model.goal).toEqual({ title: "Win", line: "By a lot" });
    expect(model.cards.map((card) => [card.kind === "thread" ? card.title : card.id, card.state])).toEqual([
      ["Broken", "stuck"], ["stuck", "stuck"], [null, "moving"], ["Checked", "review"], ["Slow", "queued"], ["Finished", "done"],
    ]);
    expect(model.threads.map((entry) => entry.title)).toEqual(["Finished", "Slow", "Broken", "Checked", null]);
    expect(model.threads[2]).toMatchObject({ done: 0, stopped: 1, goal: "Why Broken" });
  });

  it("lists a task once, though two threads name it", () => {
    const model = swarmOverview(board([review], [["A", ["review"]], ["B", ["review"]]]));
    expect(model.threads.map((entry) => entry.tasks.length)).toEqual([1, 0]);
  });

  it("falls back to the plan's status for a thread without tasks", () => {
    const states = swarmOverview(board([lead], [["A", [], "done"], ["B", [], "active"], ["C", [], "blocked"], ["D", [], "todo"], ["E", []]])).threads.map((entry) => entry.state);
    expect(states).toEqual(["done", "moving", "stuck", "queued", null]);
  });

  it("asks for the user only on behalf of the coordinator", () => {
    expect(swarmOverview(board(all)).needs).toEqual([]);
    expect(swarmOverview(board(all), true).cards[0]).toMatchObject({ id: "needs", alerts: [{ member: "coordinator", issue: "asking" }] });
    const troubled = member("coordinator", { activity: activity({ issue: "quota" }) });
    expect(swarmOverview(board([troubled, done])).needs).toEqual([{ member: "coordinator", issue: "quota" }]);
  });

  it("closes what is left when the coordinator is done", () => {
    const closing = member("coordinator", { lastPost: post("@all [done] Thank you") });
    expect(swarmOverview(board([closing, review, done])).counts.done).toBe(2);
    expect(swarmOverview(board([closing, review, moving])).counts.review).toBe(1);
  });

  it("leaves narrators and monitors out", () => {
    expect(swarmOverview(board([member("narrator-2"), member("watch", { role: "monitor" }), done])).tasks).toHaveLength(1);
  });
});

it("sorts the members into sections", () => {
  const names = (list: SwarmMember[]) => list.map((entry) => entry.name);
  const sections = memberSections(all);
  expect(sections.coordinator?.name).toBe("coordinator");
  expect(names(sections.active)).toEqual(["stuck", "moving"]);
  expect(names(sections.standingBy)).toEqual(["review", "done", "queued"]);
  expect(names(sections.retired)).toEqual(["gone", "failed"]);
});
