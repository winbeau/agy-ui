import type { AppInfo, Project, SwarmSummary, ThreadSummary, WorktreesResult } from "~/api/types";
import type { MessageKey } from "~/i18n/en";
import { basename, normalizePathKey as normalize } from "~/lib/format";
import { isShownAgent } from "~/lib/primaryAgent";
import { isQuickChatFolder, isScratchOrTempPath } from "~/lib/quickChats";
import type { Filters, SidebarOrder, SidebarScope } from "~/state/prefs";
import { hiddenProjectKeys, isActiveRootThread, isCatalogStub } from "~/state/store";
import { hasUnseenFailure, isBusy, needsThreadAttention, threadAttention } from "~/state/threadState";

export const THREADS_SHOWN = 6;
export const SWARMS_SHOWN = 4;
export const SHOW_MORE = 5;

/** Keys of the lists that are not a project's; a real path never starts with NUL. */
export const QUICK_KEY = "\u0000quick";
export const ARCHIVED_KEY = "\u0000archived";
export const SWARMS_KEY = "\u0000swarms";

/** Every row is this high; `gap` adds the space above it, so offsets are exact. */
export const ROW_HEIGHT = 32;
const SECTION_GAP = 16;
const PROJECT_GAP = 4;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type ProjectRef = Pick<Project, "path" | "name" | "exists" | "pinned" | "hidden">;
export type RowStatus = "input" | "error" | "running" | "unread";
export type HeadingId = "swarms" | "pinned" | "projects" | "quick" | "older" | "missing" | "archived";

/** How deep a row's text sits: at the heading, under a folder, or under another conversation. The row
 * itself always takes the whole width. */
export type Indent = 0 | 1 | 2;
export const INDENTS = ["ps-2", "ps-[30px]", "ps-[46px]"] as const;

interface RowBase {
  key: string;
  gap?: number;
}

export type SidebarRow = RowBase &
  (
    | { kind: "heading"; heading: HeadingId; count: number; open: boolean; /** What goes on in a folded section. */ status: RowStatus | null }
    | { kind: "swarm"; swarm: SwarmSummary }
    | { kind: "swarmError"; message: string }
    | { kind: "project"; project: ProjectRef; suffix?: string; collapsed: boolean; status: RowStatus | null }
    | { kind: "thread"; thread: ThreadSummary; indent: Indent; context?: string; childrenOpen: boolean; /** Set for a linked child listed under its parent. */ parentId?: string }
    | { kind: "more"; path: string; indent: Indent; /** How many rows the next click adds; 0 folds the list again. */ step: number }
    | { kind: "subgroup"; group: string; count: number; open: boolean }
    | { kind: "loadall" }
    | { kind: "empty"; text: MessageKey; indent: Indent }
  );

export function rowHeight(row: SidebarRow) {
  return ROW_HEIGHT + (row.gap ?? 0);
}

export function rowOffsets(rows: readonly SidebarRow[]) {
  const offsets = [0];
  for (const row of rows) offsets.push(offsets.at(-1)! + rowHeight(row));
  return offsets;
}

function upperBound(offsets: readonly number[], value: number) {
  let low = 0;
  let high = offsets.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (offsets[middle]! <= value) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The rows that touch the span from `from` to `to`, as a half-open range. */
export function rowRange(offsets: readonly number[], from: number, to: number): [start: number, end: number] {
  const count = offsets.length - 1;
  const start = Math.min(count, Math.max(0, upperBound(offsets, from) - 1));
  return [start, Math.max(start, Math.min(count, upperBound(offsets, to)))];
}

/** A clock for one row that only moves when its age label can change, so old rows never render again. */
export function rowClock(updatedAt: number, now: number) {
  const age = Math.max(0, now - updatedAt);
  if (age >= 31 * DAY) return updatedAt + 31 * DAY;
  const step = age < HOUR ? MINUTE / 2 : age < DAY ? 5 * MINUTE : HOUR;
  return updatedAt + Math.floor(age / step) * step;
}

/** The first rows of a list, and further down only those that have to stay in sight. */
export function limitRows<T>(list: readonly T[], limit: number, keep: (item: T) => boolean): readonly T[] {
  return list.length <= limit ? list : list.filter((item, index) => index < limit || keep(item));
}

/** How many rows the row below a shortened list adds: 0 folds the list again, null needs no such row. */
export function moreStep(total: number, shown: number, base: number, extra: number): number | null {
  if (total > shown) return Math.min(SHOW_MORE, total - shown);
  return extra > 0 && total > base ? 0 : null;
}

export function projectStatus(threads: readonly ThreadSummary[], unread: Record<string, boolean>): RowStatus | null {
  if (threads.some((thread) => threadAttention(thread) === "input")) return "input";
  if (threads.some(hasUnseenFailure)) return "error";
  if (threads.some((thread) => thread.status === "running")) return "running";
  return threads.some((thread) => unread[thread.id]) ? "unread" : null;
}

/** How many loaded threads "Archive inactive chats" would put away in one folder. */
export function archivableCount(threads: Record<string, ThreadSummary>, path: string) {
  const key = normalize(path);
  return Object.values(threads).filter(
    (thread) =>
      !thread.parent &&
      !thread.live &&
      !isBusy(thread) &&
      !thread.archived &&
      !thread.pinned &&
      !thread.openQuestion &&
      !thread.internal &&
      normalize(thread.cwd) === key,
  ).length;
}

export interface ProjectEntry {
  project: ProjectRef;
  key: string;
  list: ThreadSummary[];
  latest: number;
  containsActive: boolean;
  /** Added by the user or pinned: listed even with no visible threads. */
  manual: boolean;
  /** Pinned, busy or holding the open thread: always in the main list. */
  sticky: boolean;
}

export interface GroupInput {
  threads: Record<string, ThreadSummary>;
  projects: Project[];
  worktrees: Record<string, WorktreesResult>;
  app: Pick<AppInfo, "quickChatDirs" | "homeDir"> | null;
  unread: Record<string, boolean>;
  filters: Filters;
  scope: SidebarScope;
  activityDays: number;
  now: number;
  activeId: string | null;
  activeCwd: string | null;
  /** Stands for the folders the core does not list as projects. */
  otherName: string;
}

export interface ThreadGroups {
  workspaces: ProjectEntry[];
  older: ProjectEntry[];
  missing: ProjectEntry[];
  quick: ThreadSummary[];
  pinned: ThreadSummary[];
  archived: ThreadSummary[];
  suffixes: Map<string, string>;
  worktreeLabel: (cwd: string | null) => string | undefined;
  isQuickChat: (cwd: string | null) => boolean;
}

function byRecent(a: ThreadSummary, b: ThreadSummary) {
  return b.updatedAt - a.updatedAt;
}

function byPinThenRecent(a: ThreadSummary, b: ThreadSummary) {
  return Number(b.pinned) - Number(a.pinned) || byRecent(a, b);
}

function memoize<T>(compute: (path: string) => T) {
  const known = new Map<string, T>();
  return (path: string | null) => {
    const key = path ?? "";
    if (!known.has(key)) known.set(key, compute(key));
    return known.get(key)!;
  };
}

/** Folders that are linked worktrees of another listed project, by folder key. */
function worktreeParents(worktrees: GroupInput["worktrees"], projects: Project[]) {
  const known = new Map(projects.map((project) => [normalize(project.path), project]));
  const parents = new Map<string, { mainKey: string; label: string }>();
  for (const [cwd, info] of Object.entries(worktrees)) {
    if (!info?.isRepo || !info.mainRoot) continue;
    const mainKey = normalize(info.mainRoot);
    const main = known.get(mainKey);
    if (!main) continue;
    for (const worktree of info.worktrees) {
      const key = normalize(worktree.path);
      const project = known.get(key);
      if (key === mainKey || project?.pinned || Boolean(project?.hidden) !== Boolean(main.hidden)) continue;
      parents.set(key, { mainKey, label: worktree.branch ?? basename(worktree.path) });
    }
    const selfKey = normalize(cwd);
    const self = known.get(selfKey);
    if (selfKey !== mainKey && !parents.has(selfKey) && !self?.pinned && Boolean(self?.hidden) === Boolean(main.hidden)) {
      const matched = info.worktrees.find((worktree) => normalize(worktree.path) === selfKey);
      parents.set(selfKey, { mainKey, label: matched?.branch ?? basename(cwd) });
    }
  }
  return parents;
}

export function groupThreads(input: GroupInput): ThreadGroups {
  const { threads, projects, app, unread, filters, scope, activityDays, now, activeId, activeCwd } = input;
  const parents = worktreeParents(input.worktrees, projects);
  const rawKey = memoize(normalize);
  const folderKey = memoize((cwd) => parents.get(normalize(cwd))?.mainKey ?? normalize(cwd));
  const isQuickChat = memoize((cwd) => isQuickChatFolder(cwd, projects, app));

  const roots = Object.values(threads)
    .filter((thread) => !thread.parent && isShownAgent(thread.agentId))
    .sort(byRecent);
  // A thread that works, waits or has news shows whatever the filters say.
  const active = new Set(roots.filter((thread) => isActiveRootThread(thread, filters, unread)).map((thread) => thread.id));
  const matches = (thread: ThreadSummary) =>
    (scope === "all" || thread.source === "verre") &&
    (filters.sources.length === 0 || filters.sources.includes(thread.source)) &&
    (!thread.internal || filters.showInternal || filters.sources.includes("exec")) &&
    (!isCatalogStub(thread) || filters.showInternal);

  const byProject = new Map<string, ThreadSummary[]>();
  const activeFolders = new Set<string>();
  const matching: ThreadSummary[] = [];
  const shelf: ThreadSummary[] = [];
  for (const thread of roots) {
    const isActive = active.has(thread.id);
    if (!isActive && !matches(thread)) continue;
    if (thread.archived && !isActive && !filters.showArchived) {
      shelf.push(thread);
      continue;
    }
    const key = folderKey(thread.cwd);
    if (isActive) activeFolders.add(key);
    matching.push(thread);
    const list = byProject.get(key);
    if (list) list.push(thread);
    else byProject.set(key, [thread]);
  }
  for (const list of byProject.values()) list.sort(byPinThenRecent);

  const hidden = hiddenProjectKeys(projects);
  const visibleFolder = (key: string) => filters.showHidden || !hidden.has(key) || activeFolders.has(key);
  const pinned = matching.filter((thread) => thread.pinned && !thread.archived && visibleFolder(folderKey(thread.cwd)));
  const archived = shelf.filter((thread) => visibleFolder(folderKey(thread.cwd)));
  const quick = [...byProject]
    .filter(([key]) => isQuickChat(key) && visibleFolder(key))
    .flatMap(([, list]) => list)
    .sort(byPinThenRecent);

  const shown = projects.filter((project) => {
    const key = rawKey(project.path);
    return (
      visibleFolder(key) &&
      !parents.has(key) &&
      !isQuickChat(key) &&
      (scope === "all" || project.pinned || project.threadCount === 0 || byProject.has(key))
    );
  });
  const known = new Set(projects.map((project) => rawKey(project.path)));
  const other = [...byProject]
    .filter(([key]) => !known.has(key) && !parents.has(key) && !isQuickChat(key))
    .flatMap(([, list]) => list)
    .sort(byPinThenRecent);

  const names = new Map<string, number>();
  for (const { name } of shown) names.set(name.toLowerCase(), (names.get(name.toLowerCase()) ?? 0) + 1);
  const suffixes = new Map<string, string>();
  for (const { name, path } of shown) {
    if (names.get(name.toLowerCase())! > 1) suffixes.set(path, path.split(/[\\/]/).filter(Boolean).at(-2) ?? "");
  }

  const activeKey = activeCwd === null ? null : folderKey(activeCwd);
  const cutoff = activityDays === 0 ? null : now - activityDays * DAY;
  const workspaces: ProjectEntry[] = [];
  const older: ProjectEntry[] = [];
  const missing: ProjectEntry[] = [];
  for (const project of shown) {
    const key = rawKey(project.path);
    const list = byProject.get(key) ?? [];
    const newest = list.length > 0 ? Math.max(...list.map((thread) => thread.updatedAt)) : null;
    const latest = newest ?? (project.threadCount === 0 ? project.lastActivityAt : project.lastRootActivityAt);
    const containsActive = key === activeKey || list.some((thread) => thread.id === activeId);
    const manual = project.pinned || (scope === "all" && (project.added || project.threadCount === 0));
    const entry = { project, key, list, latest: latest ?? 0, containsActive, manual, sticky: project.pinned || activeFolders.has(key) || containsActive };
    if (entry.sticky) workspaces.push(entry);
    else if (!project.exists || isScratchOrTempPath(project.path)) {
      if (list.length > 0) missing.push(entry);
    } else if ((list.length > 0 || manual) && (cutoff === null || latest === null || latest >= cutoff)) workspaces.push(entry);
    else older.push(entry);
  }
  const byLatest = (a: ProjectEntry, b: ProjectEntry) => b.latest - a.latest;
  workspaces.sort((a, b) => Number(b.project.pinned) - Number(a.project.pinned) || byLatest(a, b));
  older.sort(byLatest);
  missing.sort(byLatest);
  if (other.length > 0) {
    const entry: ProjectEntry = {
      project: { path: "", name: input.otherName, exists: true, pinned: false, hidden: false },
      key: "",
      list: other,
      latest: other[0]!.updatedAt,
      containsActive: false,
      manual: false,
      sticky: other.some((thread) => active.has(thread.id)),
    };
    (entry.sticky ? workspaces : missing).push(entry);
  }
  return {
    workspaces,
    older,
    missing,
    quick,
    pinned,
    archived,
    suffixes,
    worktreeLabel: (cwd) => parents.get(rawKey(cwd))?.label,
    isQuickChat,
  };
}

export interface RowInput {
  groups: ThreadGroups;
  swarms: SwarmSummary[];
  swarmError: string | null;
  activeSwarm: string | null;
  filters: Filters;
  scope: SidebarScope;
  order: SidebarOrder;
  unread: Record<string, boolean>;
  projectExpanded: Record<string, boolean>;
  groupsOpen: Record<string, boolean>;
  /** Rows shown beyond the first ones, per list. */
  extra: Record<string, number>;
  childrenOpen: Record<string, boolean>;
  childrenLoading: Record<string, boolean>;
  childrenOf: Map<string, ThreadSummary[]>;
  activeId: string | null;
  /** The parent of the open thread, when it is a linked child. */
  activeParentId: string | null;
  threadsLoaded: boolean;
  hasOlder: boolean;
  quickChatsName: string;
}

export function buildRows(input: RowInput): SidebarRow[] {
  const { groups, filters, groupsOpen, projectExpanded, unread, activeId } = input;
  const rows: SidebarRow[] = [];
  const filtering = filters.sources.length > 0;
  const scoped = input.scope === "verre";
  const isOpen = (thread: ThreadSummary) => thread.id === activeId || thread.id === input.activeParentId;
  const keep = (thread: ThreadSummary) => isOpen(thread) || needsThreadAttention(thread) || !!unread[thread.id];

  /** Adds a section's heading and tells whether the section is open. */
  const heading = (id: HeadingId, count: number, openByDefault: boolean, threads: ThreadSummary[] = []) => {
    const open = groupsOpen[id] ?? openByDefault;
    rows.push({ kind: "heading", key: `h:${id}`, gap: rows.length > 0 ? SECTION_GAP : 0, heading: id, count, open, status: open ? null : projectStatus(threads, unread) });
    return open;
  };

  const pushMore = (path: string, total: number, shown: number, base: number, indent: Indent) => {
    const step = moreStep(total, shown, base, input.extra[path] ?? 0);
    if (step !== null) rows.push({ kind: "more", key: `m:${path}`, path, indent, step });
  };

  const pushThread = (thread: ThreadSummary, section: string, context?: string) => {
    const indent = section === "project" ? 1 : 0;
    const childrenOpen = thread.childCount > 0 && !!input.childrenOpen[thread.id];
    rows.push({ kind: "thread", key: `${section}:${thread.id}`, thread, indent, context, childrenOpen });
    if (!childrenOpen) return;
    const children = input.childrenOf.get(thread.id) ?? [];
    if (children.length === 0) {
      rows.push({ kind: "empty", key: `ce:${section}:${thread.id}`, text: input.childrenLoading[thread.id] ? "common.loading" : "drawer.noChildren", indent: indent === 0 ? 1 : 2 });
    }
    for (const child of children) {
      rows.push({ kind: "thread", key: `c:${section}:${thread.id}:${child.id}`, thread: child, indent: indent === 0 ? 1 : 2, childrenOpen: false, parentId: thread.id });
    }
  };

  const pushThreads = (list: ThreadSummary[], section: string, path: string, context?: (thread: ThreadSummary) => string | undefined) => {
    const shown = limitRows(list, THREADS_SHOWN + (input.extra[path] ?? 0), keep);
    for (const thread of shown) pushThread(thread, section, context?.(thread));
    pushMore(path, list.length, shown.length, THREADS_SHOWN, section === "project" ? 1 : 0);
  };

  const folderName = (thread: ThreadSummary) => (groups.isQuickChat(thread.cwd) ? input.quickChatsName : basename(thread.cwd) || undefined);

  // A folder whose threads are all filtered out, or belong to another program, would render as an
  // empty row; only added, pinned or active folders stay.
  const listed = (entry: ProjectEntry) => entry.list.length > 0 || (filtering ? entry.containsActive : entry.manual || entry.sticky);

  const pushProject = (entry: ProjectEntry, first: boolean, expandedByDefault: boolean) => {
    const { project, list } = entry;
    const collapsed = !(projectExpanded[project.path] ?? projectExpanded[normalize(project.path)] ?? expandedByDefault);
    rows.push({
      kind: "project",
      key: `p:${project.path}`,
      gap: first ? 0 : PROJECT_GAP,
      project,
      suffix: groups.suffixes.get(project.path),
      collapsed,
      status: collapsed ? projectStatus(list, unread) : null,
    });
    if (collapsed) return;
    if (list.length === 0) {
      rows.push({ kind: "empty", key: `e:${project.path}`, text: project.exists ? "sidebar.noThreads" : "sidebar.missing", indent: 1 });
      return;
    }
    const automated = filters.showInternal ? list.filter((thread) => thread.internal) : [];
    const own = automated.length > 0 ? list.filter((thread) => !thread.internal) : list;
    pushThreads(own, "project", project.path, (thread) => groups.worktreeLabel(thread.cwd));
    if (automated.length === 0) return;
    const group = `auto:${project.path}`;
    const open = groupsOpen[group] ?? automated.some(isOpen);
    rows.push({ kind: "subgroup", key: `g:${project.path}`, group, count: automated.length, open });
    if (open) for (const thread of automated) pushThread(thread, "project");
  };

  const pushFolded = (id: "older" | "missing", entries: ProjectEntry[]) => {
    if (entries.length > 0 && heading(id, entries.length, false)) entries.forEach((entry, index) => pushProject(entry, index === 0, false));
  };

  const pushProjects = () => {
    const workspaces = groups.workspaces.filter(listed);
    if (!heading("projects", workspaces.length, true, workspaces.flatMap(({ list }) => list))) return;
    const start = rows.length;
    const expanded = (entry: ProjectEntry) => entry.project.pinned || entry.containsActive || entry.list.some(isBusy);
    const fallback = workspaces.some(expanded) ? null : workspaces[0];
    workspaces.forEach((entry, index) => pushProject(entry, index === 0, expanded(entry) || entry === fallback));
    pushFolded("older", groups.older.filter(listed));
    pushFolded("missing", groups.missing.filter(listed));
    if (rows.length === start && input.threadsLoaded) {
      rows.push({ kind: "empty", key: "e:projects", text: filtering || scoped ? "sidebar.noMatches" : "sidebar.noProjects", indent: 0 });
    }
  };

  const pushQuickChats = () => {
    if (groups.quick.length > 0 && heading("quick", groups.quick.length, true, groups.quick)) pushThreads(groups.quick, "quick", QUICK_KEY);
  };

  if (input.swarms.length > 0) {
    if (heading("swarms", input.swarms.length, true)) {
      const shown = limitRows(input.swarms, SWARMS_SHOWN + (input.extra[SWARMS_KEY] ?? 0), (swarm) => swarm.sessionId === input.activeSwarm);
      for (const swarm of shown) rows.push({ kind: "swarm", key: `s:${swarm.sessionId}`, swarm });
      pushMore(SWARMS_KEY, input.swarms.length, shown.length, SWARMS_SHOWN, 0);
    }
  } else if (input.swarmError && heading("swarms", 0, true)) {
    rows.push({ kind: "swarmError", key: "swarmError", message: input.swarmError });
  }

  if (groups.pinned.length > 0 && heading("pinned", groups.pinned.length, true, groups.pinned)) {
    for (const thread of groups.pinned) pushThread(thread, "pinned", folderName(thread));
  }

  if (input.order === "quickChats") {
    pushQuickChats();
    pushProjects();
  } else {
    pushProjects();
    pushQuickChats();
  }

  if (groups.archived.length > 0 && heading("archived", groups.archived.length, groups.archived.some(isOpen))) {
    pushThreads(groups.archived, "archived", ARCHIVED_KEY, folderName);
  }
  if (input.hasOlder) rows.push({ kind: "loadall", key: "loadall", gap: SECTION_GAP });
  return rows;
}
