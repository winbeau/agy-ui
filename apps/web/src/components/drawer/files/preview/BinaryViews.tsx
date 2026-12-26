import { DownloadIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useT } from "~/i18n";
import { saveBlob } from "~/lib/download";
import { cn } from "~/lib/utils";
import { errorMessage, toast } from "~/state/toast";
import { Button } from "../../../ui/button";
import { PanelNotice, PanelSkeleton } from "../PanelNotice";
import { DataGrid } from "./DataGrid";
import type { BinaryView } from "./kinds";
import type { RenderedDocument } from "./officeHtml";
import { SandboxFrame } from "./SandboxFrame";
import type { Sheet } from "./sheetParser";
import { useFileBlob, useObjectUrl } from "./useFileBlob";

interface FileProps {
  cwd: string;
  path: string;
  name: string;
  version: number;
  onRetry: () => void;
}

/** What a file's bytes turn into, computed off the render path. The earlier result stays until a
 * newer version is ready. */
function useConverted<T>(blob: Blob | null, convert: (blob: Blob) => Promise<T>) {
  const [state, setState] = useState<{ value: T | null; error: string | null }>({ value: null, error: null });
  useEffect(() => {
    if (!blob) return;
    let stale = false;
    convert(blob).then(
      (value) => !stale && setState({ value, error: null }),
      (error: unknown) => !stale && setState({ value: null, error: errorMessage(error) }),
    );
    return () => {
      stale = true;
    };
  }, [blob, convert]);
  return state;
}

function Failure({ error, onRetry }: { error: string; onRetry: () => void }) {
  const t = useT();
  return <PanelNotice title={t("preview.loadFailed")} detail={error} onRetry={onRetry} />;
}

const toWord = (blob: Blob): Promise<RenderedDocument> => import("./officeHtml").then(({ renderWord }) => renderWord(blob));
const toSlides = (blob: Blob): Promise<RenderedDocument> => import("./officeHtml").then(({ renderSlides }) => renderSlides(blob));

function OfficeDocument({ convert, onRetry, ...file }: FileProps & { convert: (blob: Blob) => Promise<RenderedDocument> }) {
  const { blob, error } = useFileBlob(file.cwd, file.path, file.version);
  const page = useConverted(blob, convert);
  const failure = error ?? page.error;
  if (failure) return <Failure error={failure} onRetry={onRetry} />;
  if (!page.value) return <PanelSkeleton />;
  return <SandboxFrame title={file.name} {...page.value} />;
}

const toSheets = async (blob: Blob): Promise<Sheet[]> => {
  const [{ parseWorkbook }, bytes] = await Promise.all([import("./sheetParser"), blob.arrayBuffer()]);
  return parseWorkbook(bytes);
};

function Workbook({ onRetry, ...file }: FileProps) {
  const t = useT();
  const { blob, error } = useFileBlob(file.cwd, file.path, file.version);
  const book = useConverted(blob, toSheets);
  const [chosen, setChosen] = useState(0);
  const failure = error ?? book.error;
  if (failure) return <Failure error={failure} onRetry={onRetry} />;
  if (!book.value) return <PanelSkeleton />;
  const sheet = book.value[chosen] ?? book.value[0];
  if (!sheet) return <PanelNotice title={t("preview.loadFailed")} />;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1">
        <DataGrid key={sheet.name} data={sheet.table} label={sheet.name} />
      </div>
      {book.value.length > 1 ? (
        <div role="group" aria-label={t("preview.sheets")} className="flex shrink-0 gap-1 overflow-x-auto border-t p-1.5 [scrollbar-width:none]">
          {book.value.map(({ name }, index) => (
            <button
              key={name}
              type="button"
              aria-pressed={name === sheet.name}
              onClick={() => setChosen(index)}
              className={cn(
                "h-7 max-w-48 shrink-0 cursor-pointer truncate rounded-lg px-2.5 text-xs text-secondary-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                name === sheet.name && "bg-secondary font-medium text-foreground",
              )}
            >
              {name}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Media({ view, onRetry, ...file }: FileProps & { view: "audio" | "video" }) {
  const t = useT();
  const { blob, error } = useFileBlob(file.cwd, file.path, file.version);
  const url = useObjectUrl(blob);
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [url]);
  if (error) return <Failure error={error} onRetry={onRetry} />;
  if (broken) return <PanelNotice title={t("preview.loadFailed")} detail={blob?.type} />;
  if (!url) return <PanelSkeleton />;
  return (
    <div className="flex h-full items-center justify-center p-4">
      {view === "audio" ? (
        <audio controls src={url} title={file.name} onError={() => setBroken(true)} className="w-full max-w-lg" />
      ) : (
        <video controls playsInline src={url} title={file.name} onError={() => setBroken(true)} className="max-h-full max-w-full rounded-lg bg-black" />
      )}
    </div>
  );
}

function supportsInlinePdf(): boolean {
  if ("pdfViewerEnabled" in navigator && navigator.pdfViewerEnabled === false) return false;
  if (window.matchMedia?.("(pointer: coarse)").matches) return false;
  // WebKitGTK on Linux renders blank or triggers download for inline PDFs in iframes.
  return !(/Linux/i.test(navigator.userAgent) && /AppleWebKit/i.test(navigator.userAgent) && !/Chrome|Edg/i.test(navigator.userAgent));
}

export function PdfView({ onRetry, ...file }: FileProps) {
  const t = useT();
  const { blob, error } = useFileBlob(file.cwd, file.path, file.version);
  const inline = useMemo(supportsInlinePdf, []);
  const url = useObjectUrl(inline ? blob : null);
  if (error) return <Failure error={error} onRetry={onRetry} />;
  if (!inline && blob) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
        <p className="max-w-sm text-sm text-secondary-foreground">{t("preview.pdfFallback")}</p>
        <Button size="sm" variant="outline" onClick={() => void saveBlob(/\.pdf$/i.test(file.name) ? file.name : `${file.name}.pdf`, blob).catch((reason: unknown) => toast.error(errorMessage(reason)))}>
          <DownloadIcon />
          {t("preview.downloadPdf")}
        </Button>
      </div>
    );
  }
  if (!url) return <PanelSkeleton />;
  return <iframe src={url} title={file.name} className="block h-full w-full border-0 bg-background" />;
}

export function BinaryFile({ view, ...file }: FileProps & { view: BinaryView }) {
  switch (view) {
    case "word":
      return <OfficeDocument key="word" convert={toWord} {...file} />;
    case "slides":
      return <OfficeDocument key="slides" convert={toSlides} {...file} />;
    case "sheet":
      return <Workbook {...file} />;
    default:
      return <Media view={view} {...file} />;
  }
}
