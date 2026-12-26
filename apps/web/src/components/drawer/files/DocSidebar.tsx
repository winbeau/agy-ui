import { ChevronDownIcon, FileIcon, RefreshCwIcon } from "lucide-react";
import { useCallback, useState } from "react";
import { useT } from "~/i18n";
import { docTitle } from "~/lib/docTitle";
import { cn } from "~/lib/utils";
import { actions, useStore } from "~/state/store";
import { Button } from "../../ui/button";
import { Tip } from "../../ui/overlay";
import { artifactRef } from "../artifacts/artifactModel";
import { type ArtifactSource, useArtifactSources } from "../artifacts/useArtifactList";
import { artifactIcon, CountPill, HomeRow } from "../home/rows";
import { useDocs } from "./docStore";
import { FileTree, fileHandlers, type FileOpeners } from "./FileTree";
import { onListKeyDown } from "./listKeys";
import { openFound } from "./openFound";
import { PanelNotice } from "./PanelNotice";
import { splitPath } from "./paths";
import { RowActions } from "./RowActions";
import { SearchField } from "./SearchField";
import { refreshTree } from "./treeStore";
import { useFileSearch } from "./useFileSearch";

const SEARCH_LIMIT = 100;

/** What choosing an entry does. A double or middle click always opens a tab of its own. */
export interface SidebarOpeners {
  onOpenFile: (cwd: string, path: string) => void;
  onOpenArtifact: (path: string) => void;
}

function Heading({ title, count, open, onToggle, children }: { title: string; count?: number; open: boolean; onToggle: () => void; children?: React.ReactNode }) {
  return (
    <div className="flex h-8 shrink-0 items-center gap-1 ps-4 pe-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-w-0 cursor-pointer items-center gap-1.5 rounded text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="truncate">{title}</span>
        {count === undefined ? null : <CountPill count={count} />}
        <ChevronDownIcon className={cn("size-3.5 shrink-0 transition-transform motion-reduce:transition-none", !open && "-rotate-90")} />
      </button>
      {children ? <div className="ms-auto flex">{children}</div> : null}
    </div>
  );
}

export function DocSidebar({ threadId, filterFocus, onOpenFile, onOpenArtifact }: SidebarOpeners & { threadId: string; filterFocus?: number }) {
  const t = useT();
  const cwd = useStore((s) => (s.threads[threadId] ?? s.open[threadId]?.summary)?.cwd ?? null);
  const workspaceOpen = useDocs((s) => s.workspaceOpen);
  return (
    <>
      <Artifacts threadId={threadId} grow={!workspaceOpen} onOpenArtifact={onOpenArtifact} />
      <Heading title={t("panel.workspace")} open={workspaceOpen} onToggle={() => useDocs.setState({ workspaceOpen: !workspaceOpen })}>
        {cwd ? (
          <Tip label={t("changes.refresh")}>
            <Button size="icon-xs" variant="ghost-muted" aria-label={t("changes.refresh")} onClick={() => refreshTree(cwd)}>
              <RefreshCwIcon />
            </Button>
          </Tip>
        ) : null}
      </Heading>
      {!workspaceOpen ? null : cwd ? (
        <Workspace key={cwd} threadId={threadId} cwd={cwd} filterFocus={filterFocus} onOpenFile={onOpenFile} />
      ) : (
        <PanelNotice title={t("changes.noFolder")} className="px-4 py-4" />
      )}
    </>
  );
}

function Artifacts({ threadId, grow, onOpenArtifact }: Pick<SidebarOpeners, "onOpenArtifact"> & { threadId: string; grow: boolean }) {
  const t = useT();
  const open = useDocs((s) => s.artifactsOpen);
  const sources = useArtifactSources(threadId);
  const count = sources.reduce((sum, { artifacts }) => sum + (artifacts?.length ?? 0), 0);
  if (count === 0 && !sources.some(({ error }) => error)) return <div className="h-1.5 shrink-0" />;
  const own = sources[0]!.sessionId;
  const rows = ({ sessionId, artifacts, error, refresh }: ArtifactSource) => (
    <div key={sessionId}>
      {error ? <PanelNotice title={error} onRetry={refresh} className="px-2 py-2" /> : null}
      {artifacts?.map((artifact) => {
        const path = artifactRef(own, sessionId, artifact.relPath);
        const handlers = fileHandlers(path, { onOpen: onOpenArtifact, onOpenTab: (chosen) => actions.openPanel({ kind: "artifact", path: chosen }) });
        return (
          <HomeRow
            key={artifact.relPath}
            icon={artifactIcon(artifact)}
            label={docTitle(artifact.name)}
            title={artifact.relPath}
            className="h-7 gap-2 px-2 text-secondary-foreground [contain-intrinsic-size:auto_1.75rem] [content-visibility:auto]"
            {...handlers}
          />
        );
      })}
    </div>
  );
  return (
    <>
      <Heading title={t("panel.artifacts")} count={count} open={open} onToggle={() => useDocs.setState({ artifactsOpen: !open })} />
      {open ? <div className={cn("overflow-y-auto px-2 pb-2", grow ? "min-h-0" : "max-h-[40%] shrink-0")}>{sources.map(rows)}</div> : null}
    </>
  );
}

function Workspace({ threadId, cwd, filterFocus, onOpenFile }: Pick<SidebarOpeners, "onOpenFile"> & { threadId: string; cwd: string; filterFocus?: number }) {
  const t = useT();
  const canMention = useStore((s) => !!(s.threads[threadId] ?? s.open[threadId]?.summary)?.resumable);
  const [query, setQuery] = useState("");
  const search = useFileSearch(cwd, query, SEARCH_LIMIT);
  const onOpen = useCallback((path: string) => onOpenFile(cwd, path), [cwd, onOpenFile]);
  const onOpenTab = useCallback((path: string) => actions.openPreviewDrawer(cwd, path), [cwd]);
  const results: FileOpeners = { onOpen: (path) => void openFound(cwd, path, onOpen, () => setQuery("")), onOpenTab };
  return (
    <div className="group/list flex min-h-0 flex-1 flex-col" onKeyDown={(event) => onListKeyDown(event, () => setQuery(""))}>
      <div className="shrink-0 px-3 pb-1.5">
        <SearchField
          value={query}
          onChange={setQuery}
          label={t("files.filter")}
          pending={search.pending}
          focusKey={filterFocus}
          className="h-8 border-transparent bg-muted sm:h-7 sm:text-xs dark:bg-muted"
        />
      </div>
      {query.trim() ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {search.error ? (
            <PanelNotice title={search.error} onRetry={search.retry} className="px-2 py-4" />
          ) : search.paths.length === 0 && !search.pending ? (
            <PanelNotice title={t("composer.noFiles")} className="px-2 py-4" />
          ) : (
            search.paths.map((path, index) => (
              <FoundFile key={path} threadId={threadId} cwd={cwd} path={path} first={index === 0} stale={search.pending} canMention={canMention} {...results} />
            ))
          )}
        </div>
      ) : (
        <FileTree threadId={threadId} cwd={cwd} canMention={canMention} onOpen={onOpen} onOpenTab={onOpenTab} />
      )}
    </div>
  );
}

function FoundFile({
  threadId,
  cwd,
  path,
  first,
  stale,
  canMention,
  ...openers
}: FileOpeners & { threadId: string; cwd: string; path: string; first: boolean; stale: boolean; canMention: boolean }) {
  const { dir, name } = splitPath(path);
  return (
    <div title={path} className="group/file flex h-7 items-center rounded-lg pe-1 hover:bg-muted">
      <button
        type="button"
        data-entry
        data-stale={stale ? "" : undefined}
        {...fileHandlers(path, openers)}
        className={cn(
          "flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-2 text-left text-sm outline-none focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          // The first result is what Enter opens while the filter has the focus.
          first && "group-has-[[data-list-search]:focus]/list:bg-muted",
        )}
      >
        <FileIcon className="size-4 shrink-0 text-muted-foreground" />
        <span className={cn("truncate", dir ? "max-w-[70%] shrink-0" : "min-w-0")}>{name}</span>
        <span className="min-w-0 truncate text-xs text-muted-foreground">{dir}</span>
      </button>
      <RowActions threadId={threadId} cwd={cwd} path={path} canMention={canMention} />
    </div>
  );
}
