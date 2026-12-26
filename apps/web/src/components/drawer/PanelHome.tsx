import { FileIcon } from "lucide-react";
import { useState } from "react";
import { flushSync } from "react-dom";
import type { BackgroundTask, SwarmArtifact, ThreadSummary } from "~/api/types";
import { type MessageKey, useT } from "~/i18n";
import { docTitle } from "~/lib/docTitle";
import { cn } from "~/lib/utils";
import { actions, type RightDrawer, useIsLocalDesktop, useStore } from "~/state/store";
import { parentLookup, swarmOfThread, useSwarms } from "~/state/swarm";
import { setSidebar } from "./files/docStore";
import { onListKeyDown } from "./files/listKeys";
import { openFound } from "./files/openFound";
import { PanelNotice } from "./files/PanelNotice";
import { splitPath } from "./files/paths";
import { SearchField } from "./files/SearchField";
import { useFileSearch } from "./files/useFileSearch";
import { isAtWork, useBackgroundTasks, useSubagents, useThreadArtifacts } from "./home/hooks";
import { ArtifactRow, BackgroundTaskRow, CountPill, HomeRow, SubagentRow } from "./home/rows";
import { PANEL_KINDS, type PanelIcon } from "./PanelTabs";

const SECTION_LIMIT = 4;
const MATCH_LIMIT = 20;
const FILE_LIMIT = 30;

const NO_ARTIFACTS: SwarmArtifact[] = [];
const NO_TASKS: BackgroundTask[] = [];

/** The page a new tab starts on: every panel, and what this conversation has produced. A query
 * searches all of it together with the files of the working folder. */
export function PanelHome({ threadId }: { threadId: string }) {
  return <Home key={threadId} threadId={threadId} />;
}

interface PanelLink {
  key: string;
  icon: PanelIcon;
  label: MessageKey;
  open: () => void;
}

function usePanelLinks(threadId: string, cwd: string | null): PanelLink[] {
  const local = useIsLocalDesktop();
  const list = useSwarms((s) => s.list);
  const memberOf = useSwarms((s) => s.memberOf);
  const inSwarm = useStore((s) => swarmOfThread(threadId, parentLookup(s.threads), { list, memberOf }) !== null);
  const link = (panel: RightDrawer, label = PANEL_KINDS[panel.kind].label, icon = PANEL_KINDS[panel.kind].icon): PanelLink => ({
    key: panel.kind,
    icon,
    label,
    open: () => actions.openPanel(panel),
  });
  return [
    link({ kind: "changes" }),
    link({ kind: "files", view: "tree" }, "panel.openFile", FileIcon),
    ...(local && cwd ? [{ key: "terminal", icon: PANEL_KINDS.terminal.icon, label: PANEL_KINDS.terminal.label, open: () => actions.openTerminal(cwd) }] : []),
    link({ kind: "side" }),
    ...(inSwarm ? [link({ kind: "swarm" })] : []),
    link({ kind: "artifacts" }),
  ];
}

const artifactRow = (artifact: SwarmArtifact) => <ArtifactRow key={artifact.relPath} artifact={artifact} />;
const taskRow = (task: BackgroundTask) => <BackgroundTaskRow key={task.id} task={task} />;

function Home({ threadId }: { threadId: string }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const cwd = useStore((s) => (s.threads[threadId] ?? s.open[threadId]?.summary)?.cwd ?? null);
  const links = usePanelLinks(threadId, cwd);
  const artifacts = useThreadArtifacts(threadId);
  const tasks = useBackgroundTasks(threadId);
  const subagents = useSubagents(threadId, tasks.working);
  const subagentRow = (thread: ThreadSummary) => <SubagentRow key={thread.id} thread={thread} working={isAtWork(thread, tasks.working)} />;
  const files = useFileSearch(cwd, query, FILE_LIMIT);

  const text = query.trim().toLowerCase();
  const find = <T,>(entries: T[], name: (entry: T) => string) => entries.filter((entry) => name(entry).toLowerCase().includes(text)).slice(0, MATCH_LIMIT);
  const linkRow = ({ key, icon, label, open }: PanelLink) => <HomeRow key={key} strong icon={icon} label={t(label)} onClick={open} />;

  const results = text
    ? [
        ...links.filter(({ label }) => t(label).toLowerCase().includes(text)).map(linkRow),
        ...find(artifacts.artifacts ?? NO_ARTIFACTS, ({ relPath }) => `${docTitle(relPath)}\n${relPath}`).map(artifactRow),
        ...find(subagents, ({ title }) => title).map(subagentRow),
        ...find(tasks.tasks ?? NO_TASKS, ({ title, command }) => `${title}\n${command ?? ""}`).map(taskRow),
        ...files.paths.map((path) => {
          const { dir, name } = splitPath(path);
          const onFile = (file: string) => cwd && actions.openPreviewDrawer(cwd, file);
          const onFolder = () => {
            setSidebar("files", true);
            actions.openPanel({ kind: "files", view: "tree" });
          };
          return (
            <HomeRow
              key={`file:${path}`}
              icon={FileIcon}
              label={name}
              detail={dir}
              title={path}
              data-stale={files.pending ? "" : undefined}
              className={cn(files.pending && "opacity-60")}
              onClick={() => cwd && void openFound(cwd, path, onFile, onFolder)}
            />
          );
        }),
      ]
    : [];

  return (
    <div className="group/list min-h-0 flex-1 overflow-y-auto" onKeyDown={(event) => onListKeyDown(event, () => setQuery(""))}>
      <div className="mx-auto w-full max-w-2xl px-7 pt-11 pb-8">
        <SearchField
          value={query}
          onChange={setQuery}
          label={t("panel.search")}
          pending={files.pending}
          focusOnMount
          className="h-10 rounded-full bg-background ps-10 focus-visible:ring-[3px] sm:h-9.5 dark:bg-background"
        />
        {text ? (
          <div className="pt-4.5 [&>:first-child:is([data-entry]:not([data-stale]))]:group-has-[[data-list-search]:focus]/list:bg-muted">
            {results}
            {files.error ? <PanelNotice title={files.error} onRetry={files.retry} className="py-4" /> : null}
            {results.length === 0 && !files.pending && !files.error ? <PanelNotice title={t("find.noResults")} /> : null}
          </div>
        ) : (
          <>
            <div className="pt-4.5">{links.map(linkRow)}</div>
            <Section title={t("panel.artifacts")} entries={artifacts.artifacts ?? NO_ARTIFACTS} row={artifactRow} error={artifacts.error} onRetry={artifacts.refresh} />
            <Section title={t("panel.subagents")} entries={subagents} row={subagentRow} />
            <Section title={t("overview.tasks")} entries={tasks.tasks ?? NO_TASKS} row={taskRow} error={tasks.error} onRetry={tasks.refresh} />
          </>
        )}
      </div>
    </div>
  );
}

function Section<T>({
  title,
  entries,
  row,
  error,
  onRetry,
}: {
  title: string;
  entries: T[];
  row: (entry: T) => React.ReactNode;
  error?: string | null;
  onRetry?: () => void;
}) {
  const t = useT();
  const [all, setAll] = useState(false);
  if (entries.length === 0 && !error) return null;
  const more = !all && entries.length > SECTION_LIMIT;
  return (
    <section className="pt-6">
      <h3 className="flex items-center gap-2 px-2.5 pb-1 text-[0.8125rem] leading-5 text-muted-foreground">
        {title}
        {entries.length > 0 ? <CountPill count={entries.length} /> : null}
      </h3>
      {error ? <PanelNotice title={error} onRetry={onRetry} className="py-4" /> : null}
      {(more ? entries.slice(0, SECTION_LIMIT) : entries).map(row)}
      {more ? (
        <button
          type="button"
          data-entry
          onClick={(event) => {
            const last = event.currentTarget.previousElementSibling;
            flushSync(() => setAll(true));
            // This button is gone now, so a keyboard user goes on with the first row it brought.
            const next = last?.nextElementSibling;
            const target = next?.matches("[data-entry]") ? next : next?.querySelector("[data-entry]");
            if (target instanceof HTMLElement) target.focus({ preventScroll: true });
          }}
          className="h-8 cursor-pointer rounded-lg px-2.5 text-[0.8125rem] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {t("overview.seeAll")}
        </button>
      ) : null}
    </section>
  );
}
