import { ImageIcon, ImageOffIcon } from "lucide-react";
import { memo, useEffect, useRef, useState } from "react";
import type { SwarmArtifact, SwarmArtifactResult } from "~/api/types";
import { useT } from "~/i18n";
import { formatBytes } from "~/lib/format";
import { actions } from "~/state/store";
import { errorMessage, toast } from "~/state/toast";
import { imageSrc, MAX_ARTIFACT_BYTES } from "./artifactModel";
import { readArtifact, useArtifactContent } from "./useArtifactContent";

const NEAR = "320px";
const DWELL_MS = 80;

export function openImage(name: string, result: SwarmArtifactResult) {
  const src = imageSrc(result);
  if (src) actions.openLightbox({ src, alt: name, filename: name });
}

const Thumbnail = memo(function Thumbnail({ sessionId, artifact }: { sessionId: string; artifact: SwarmArtifact }) {
  const t = useT();
  const { name, relPath, updatedAt, sizeBytes } = artifact;
  const ref = useRef<HTMLButtonElement>(null);
  const [near, setNear] = useState(false);
  const [broken, setBroken] = useState(false);
  const tooLarge = sizeBytes > MAX_ARTIFACT_BYTES;
  const { result, error, retry } = useArtifactContent(sessionId, relPath, updatedAt, near && !tooLarge, DWELL_MS);
  const src = result && imageSrc(result);
  const failure = tooLarge ? t("artifacts.tooLarge") : (error ?? (broken || (result && !src) ? t("preview.loadFailed") : null));

  useEffect(() => setBroken(false), [src]);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver((entries) => setNear(!!entries.at(-1)?.isIntersecting), {
      root: node.closest("[data-artifact-scroll]"),
      rootMargin: NEAR,
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const open = () => {
    if (tooLarge) return;
    if (error) retry();
    else void readArtifact(sessionId, artifact).then((content) => openImage(name, content), (reason: unknown) => toast.error(errorMessage(reason)));
  };

  return (
    <button
      ref={ref}
      type="button"
      onClick={open}
      title={failure ? `${relPath}\n${failure}` : relPath}
      aria-label={failure ? `${name}: ${failure}` : name}
      className="group/image flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border bg-muted/60 text-muted-foreground group-hover/image:border-ring/40">
        {failure ? (
          <span className="flex min-w-0 flex-col items-center gap-1.5 p-2 text-center text-2xs">
            <ImageOffIcon className="size-4 shrink-0" />
            <span className="line-clamp-3 max-w-full break-words">{failure}</span>
            <span className="tabular-nums">{formatBytes(sizeBytes)}</span>
            {error ? <span className="text-link">{t("common.retry")}</span> : null}
          </span>
        ) : src ? (
          <img src={src} alt="" decoding="async" onError={() => setBroken(true)} className="size-full object-cover" />
        ) : (
          <ImageIcon className="size-4" />
        )}
      </span>
      <span className="truncate px-0.5 text-xs text-secondary-foreground">{name}</span>
    </button>
  );
});

export function ImageGrid({ sessionId, images }: { sessionId: string; images: SwarmArtifact[] }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-3 px-2">
      {images.map((artifact) => (
        <Thumbnail key={artifact.relPath} sessionId={sessionId} artifact={artifact} />
      ))}
    </div>
  );
}
