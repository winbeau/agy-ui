import type { SwarmMember, SwarmSnapshot } from "~/api/types";
import { memberState, planStatus, type SwarmGoal, swarmPlan } from "~/lib/swarm";
import { briefTitle, closesSwarm, postLine, saysDone, shortTitle } from "./postText";

export type Issue = "error" | "quota" | "stuck";
export type TaskState = "blocked" | "active" | "review" | "queued" | "stopped" | "done";
export type CardState = "needs" | "stuck" | "moving" | "review" | "queued" | "done";

export interface SwarmTask {
  member: string;
  title: string;
  state: TaskState;
  issue: Issue | null;
  issueText: string | null;
  compacting: boolean;
  /** What the member does now, or what it last posted. */
  note: string | null;
}

export interface SwarmAlert {
  member: string;
  issue: Issue | "asking";
}

export interface ThreadCard {
  kind: "thread";
  id: string;
  /** Null for the tasks that no plan thread lists. */
  title: string | null;
  goal: string | null;
  /** Null when neither its tasks nor the plan say how a thread stands. */
  state: CardState | null;
  tasks: SwarmTask[];
  done: number;
  stopped: number;
}

export interface AlertCard {
  kind: "alerts";
  id: "needs" | "stuck";
  state: "needs" | "stuck";
  alerts: SwarmAlert[];
}

export interface SwarmOverview {
  goal: SwarmGoal | null;
  tasks: SwarmTask[];
  /** Open tasks, the ones in trouble first. */
  running: SwarmTask[];
  counts: Record<TaskState, number>;
  /** Threads as the plan orders them; tasks outside the plan come last. */
  threads: ThreadCard[];
  /** Everything the overview lists, most urgent first. */
  cards: (ThreadCard | AlertCard)[];
  needs: SwarmAlert[];
  stuck: SwarmAlert[];
}

const TASK_ORDER: Record<TaskState, number> = { blocked: 0, active: 1, review: 2, queued: 3, stopped: 4, done: 5 };
const CARD_ORDER: Record<CardState, number> = { needs: 0, stuck: 1, moving: 2, review: 3, queued: 4, done: 5 };

export function isCoordinator(member: SwarmMember) {
  return member.role === "coordinator" || member.name === "coordinator";
}

/** Narrators and monitors watch the swarm; they have no task of their own. */
export function isWorker(member: SwarmMember) {
  return !isCoordinator(member) && member.role === "worker" && !/^(?:narrator|monitor)(?:-\d+)?$/.test(member.name);
}

export function issueOf(member: SwarmMember): Issue | null {
  const issue = member.activity?.issue;
  return issue === "error" || issue === "quota" || issue === "stuck" ? issue : null;
}

export function taskState(member: SwarmMember, closed = false): TaskState {
  const issue = issueOf(member);
  if (member.killed) return issue || !member.lastPost ? "stopped" : "done";
  if (issue) return "blocked";
  if (memberState(member) === "working") return "active";
  if (!member.lastPost) return "queued";
  return closed || saysDone(member.lastPost.text) ? "done" : "review";
}

export function taskTitle(member: SwarmMember, tasks: Record<string, string>) {
  return tasks[member.name] ?? (member.brief ? briefTitle(member.brief, member.name) : "");
}

function threadState(tasks: SwarmTask[], status: string | null): CardState | null {
  const planned = planStatus(status);
  if (planned === "done") return "done";
  if (tasks.length === 0) return planned && ({ blocked: "stuck", in_progress: "moving", pending: "queued" } as const)[planned];
  const has = (state: TaskState) => tasks.some((task) => task.state === state);
  if (has("blocked")) return "stuck";
  if (has("active")) return "moving";
  if (has("review")) return "review";
  if (has("queued")) return tasks.every((task) => task.state === "queued") ? "queued" : "moving";
  return "done";
}

function thread(id: string, title: string | null, goal: string | null, status: string | null, tasks: SwarmTask[]): ThreadCard {
  const count = (state: TaskState) => tasks.filter((task) => task.state === state).length;
  return {
    kind: "thread",
    id,
    title,
    goal,
    state: threadState(tasks, status),
    tasks: tasks.toSorted((a, b) => TASK_ORDER[a.state] - TASK_ORDER[b.state]),
    done: count("done"),
    stopped: count("stopped"),
  };
}

/** Everything the Overview, the Members and the Graph say about a swarm, read from its roster, its
 * plan and what the members last did. `asking` is true while the coordinator waits for the user. */
export function swarmOverview(board: Pick<SwarmSnapshot, "goal" | "groups" | "rawPlan" | "members">, asking = false): SwarmOverview {
  const plan = swarmPlan(board);
  const coordinator = board.members.find(isCoordinator);
  const workers = board.members.filter(isWorker);
  const closed =
    !!coordinator?.lastPost && closesSwarm(coordinator.lastPost.text) && workers.every((member) => member.killed || (!issueOf(member) && memberState(member) !== "working"));

  const tasks = workers.map((member): SwarmTask => {
    const state = taskState(member, closed);
    const post = member.lastPost ? postLine(member.lastPost.text) : null;
    return {
      member: member.name,
      title: shortTitle(taskTitle(member, plan.tasks)) || member.name,
      state,
      issue: member.killed ? null : issueOf(member),
      issueText: member.activity?.issueText ?? null,
      compacting: state === "active" && !!member.activity?.compacting,
      note: (state === "active" ? member.activity?.text : null) || post,
    };
  });

  const free = new Map(tasks.map((task) => [task.member, task]));
  const threads = plan.groups.map((group, index) => {
    const own = group.owners.flatMap((name) => {
      const task = free.get(name);
      free.delete(name);
      return task ? [task] : [];
    });
    return thread(`thread-${index}`, group.name, group.detail, group.status, own);
  });
  if (free.size > 0) threads.push(thread("other", null, null, null, [...free.values()]));

  const trouble = coordinator && !coordinator.killed ? issueOf(coordinator) : null;
  const needs: SwarmAlert[] = !coordinator || closed ? [] : asking ? [{ member: coordinator.name, issue: "asking" }] : trouble ? [{ member: coordinator.name, issue: trouble }] : [];
  const stuck = tasks.flatMap((task): SwarmAlert[] => (task.state === "blocked" && task.issue ? [{ member: task.member, issue: task.issue }] : []));

  const cards: SwarmOverview["cards"] = [...threads];
  if (needs.length > 0) cards.push({ kind: "alerts", id: "needs", state: "needs", alerts: needs });
  if (stuck.length > 0) cards.push({ kind: "alerts", id: "stuck", state: "stuck", alerts: stuck });
  cards.sort((a, b) => CARD_ORDER[a.state ?? "queued"] - CARD_ORDER[b.state ?? "queued"]);

  const counts: SwarmOverview["counts"] = { blocked: 0, active: 0, review: 0, queued: 0, stopped: 0, done: 0 };
  for (const task of tasks) counts[task.state] += 1;
  const running = tasks.filter((task) => task.state === "blocked" || task.state === "active" || task.state === "review");
  running.sort((a, b) => Number(b.state === "blocked") - Number(a.state === "blocked"));
  return { goal: plan.goal, tasks, running, counts, threads, cards, needs, stuck };
}

export interface MemberSections {
  coordinator: SwarmMember | null;
  /** In trouble first, then at work. */
  active: SwarmMember[];
  standingBy: SwarmMember[];
  retired: SwarmMember[];
}

export function memberSections(members: SwarmMember[]): MemberSections {
  const newest = (a: SwarmMember, b: SwarmMember) => (b.lastPost?.seq ?? 0) - (a.lastPost?.seq ?? 0) || a.name.localeCompare(b.name);
  const rest = members.filter((member) => !isCoordinator(member));
  const present = rest.filter((member) => !member.killed);
  const active = (member: SwarmMember) => issueOf(member) !== null || memberState(member) === "working";
  return {
    coordinator: members.find(isCoordinator) ?? null,
    active: present.filter(active).sort((a, b) => Number(issueOf(b) !== null) - Number(issueOf(a) !== null) || newest(a, b)),
    standingBy: present.filter((member) => !active(member)).sort(newest),
    retired: rest.filter((member) => member.killed).sort(newest),
  };
}
