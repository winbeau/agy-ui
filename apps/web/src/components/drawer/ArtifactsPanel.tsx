import { RefreshCwIcon } from "lucide-react";
import { memo, useMemo } from "react";
import type { SwarmArtifact } from "~/api/types";
import { useT } from "~/i18n";
import { docTitle } from "~/lib/docTitle";
import { formatBytes, relativeTime } from "~/lib/format";
import { primarySessionId } from "~/lib/primaryAgent";
import { actions, useStore } from "~/state/store";
import { useNow } from "../hooks";
import { Button } from "../ui/button";
import { Tip } from "../ui/overlay";
import { Spinner } from "../ui/primitives";
import { ArtifactView } from "./artifacts/ArtifactView";
import { artifactRef, groupArtifacts } from "./artifacts/artifactModel";
import { ImageGrid } from "./artifacts/ImageGrid";
import { type ArtifactSource, useArtifactSources } from "./artifacts/useArtifactList";
import { DrawerHeader } from "./DrawerHeader";
import { DocFrame } from "./files/DocFrame";
import { useKeptScroll } from "./files/docStore";
import { PanelNotice, PanelSkeleton } from "./files/PanelNotice";
import { splitPath } from "./files/paths";
import { artifactIcon, CountPill } from "./home/rows";
import { openArtifactTab } from "./PreviewPanel";

/** One artifact in a tab of its own. */
export function ArtifactPanel({ threadId, path }: { threadId: string; path: string }) {
  if (!primarySessionId(threadId)) return <Unsupported threadId={threadId} />;
  return (
    <DocFrame kind="document" threadId={threadId} onOpenFile={actions.openPreviewDrawer} onOpenArtifact={openArtifactTab}>
      <ArtifactView threadId={threadId} path={path} />
    </DocFrame>
  );
}

function Unsupported({ threadId }: { threadId: string }) {
  const t = useT();
  const agentId = threadId.split(":", 1)[0]!;
  const agent = useStore((s) => s.agents.find((entry) => entry.id === agentId)?.name) ?? agentId;
  return <PanelNotice title={t("artifacts.unsupported", { agent })} />;
}

/** The gallery: documents, images and data the agent saved for a conversation. */
export function ArtifactsPanel({ threadId }: { threadId: string }) {
  if (!primarySessionId(threadId)) return <Unsupported threadId={threadId} />;
  return <Gallery threadId={threadId} />;
}

function Gallery({ threadId }: { threadId: string }) {
  const t = useT();
  const sources = useArtifactSources(threadId);
  const ready = sources.every(({ artifacts, error }) => artifacts !== null || error !== null);
  const failed = sources.some(({ error }) => error);
  const count = sources.reduce((sum, { artifacts }) => sum + (artifacts?.length ?? 0), 0);
  const scroll = useKeptScroll(`artifacts\n${threadId}`, ready);
  return (
    <>
      <DrawerHeader>
        <span className="min-w-0 truncate text-sm">{t("panel.artifacts")}</span>
        {count > 0 ? <CountPill count={count} /> : null}
        <Tip label={t("changes.refresh")}>
          <Button
            size="icon-sm"
            variant="ghost-muted"
            className="ms-auto"
            aria-label={t("changes.refresh")}
            onClick={() => {
              for (const { refresh } of sources) refresh();
            }}
          >
            {sources.some(({ loading }) => loading) ? <Spinner className="size-3.5" /> : <RefreshCwIcon />}
          </Button>
        </Tip>
      </DrawerHeader>
      {!ready ? (
        <PanelSkeleton />
      ) : count === 0 && !failed ? (
        <PanelNotice title={t("artifacts.empty")} detail={t("artifacts.emptyHint")} />
      ) : (
        <div ref={scroll.ref} onScroll={scroll.onScroll} data-artifact-scroll className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
          {sources.map((source) => (
            <SourceGroup key={source.sessionId} own={sources[0]!.sessionId} source={source} titled={sources.length > 1} />
          ))}
        </div>
      )}
    </>
  );
}

function SourceGroup({ own, source, titled }: { own: string; source: ArtifactSource; titled: boolean }) {
  const t = useT();
  const now = useNow(60_000);
  const { sessionId, title, artifacts, error, refresh } = source;
  const groups = useMemo(() => groupArtifacts(artifacts ?? []), [artifacts]);
  if (!artifacts?.length && !error) return null;
  const rows = (entries: SwarmArtifact[]) =>
    entries.map((artifact) => (
      <GalleryRow
        key={artifact.relPath}
        artifact={artifact}
        path={artifactRef(own, sessionId, artifact.relPath)}
        age={relativeTime(artifact.updatedAt, t, now)}
      />
    ));
  return (
    <div className="mb-4 flex flex-col gap-4">
      {titled ? <h2 className="truncate px-2 text-sm font-semibold">{title}</h2> : null}
      {error ? <PanelNotice title={error} onRetry={refresh} className="py-4" /> : null}
      {groups.document.length > 0 ? <Section title={t("artifacts.documents")}>{rows(groups.document)}</Section> : null}
      {groups.image.length > 0 ? (
        <Section title={t("artifacts.images")}>
          <ImageGrid sessionId={sessionId} images={groups.image} />
        </Section>
      ) : null}
      {groups.data.length > 0 ? <Section title={t("artifacts.data")}>{rows(groups.data)}</Section> : null}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="px-2 pb-1.5 text-xs font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

const GalleryRow = memo(function GalleryRow({ artifact, path, age }: { artifact: SwarmArtifact; path: string; age: string }) {
  const { name, relPath, sizeBytes } = artifact;
  const Icon = artifactIcon(artifact);
  return (
    <button
      type="button"
      title={relPath}
      onClick={() => openArtifactTab(path)}
      className="flex h-9 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-left text-sm outline-none [contain-intrinsic-size:auto_2.25rem] [content-visibility:auto] hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 shrink truncate">{docTitle(name)}</span>
      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{splitPath(relPath).dir}</span>
      <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{age}</span>
      <span className="w-14 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{formatBytes(sizeBytes)}</span>
    </button>
  );
});
