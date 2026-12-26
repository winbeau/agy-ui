import { EllipsisVerticalIcon, RefreshCwIcon, TableOfContentsIcon } from "lucide-react";
import { createContext, use, useMemo, useRef } from "react";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { SelectionActions } from "../../chat/SelectionActions";
import { Button } from "../../ui/button";
import { Menu, MenuPopup, MenuTrigger, Tip } from "../../ui/overlay";
import { Spinner } from "../../ui/primitives";
import { DrawerHeader } from "../DrawerHeader";
import { DocSidebar, type SidebarOpeners } from "./DocSidebar";
import { type FrameKind, setSidebar, useDocs } from "./docStore";

/** Below this width the sidebar covers the document; the classes below switch at the same 30rem. */
const NARROW_PX = 480;

const FrameContext = createContext<FrameKind>("document");

/** A tab that shows a document: a toolbar over the document and, at the right, a sidebar with the
 * other artifacts and the working folder. The document renders a `DocToolbar` and a `DocBody`, whose
 * selected text can be quoted into the conversation. */
export function DocFrame({
  kind,
  threadId,
  filterFocus,
  children,
  ...openers
}: SidebarOpeners & { kind: FrameKind; threadId: string; filterFocus?: number; children: React.ReactNode }) {
  const open = useDocs((s) => s.sidebar[kind]);
  const ref = useRef<HTMLDivElement>(null);
  const { onOpenFile, onOpenArtifact } = openers;
  const picks = useMemo(() => {
    const uncover = () => {
      if ((ref.current?.clientWidth ?? NARROW_PX) < NARROW_PX) setSidebar(kind, false);
    };
    return {
      onOpenFile: (cwd: string, path: string) => {
        uncover();
        onOpenFile(cwd, path);
      },
      onOpenArtifact: (path: string) => {
        uncover();
        onOpenArtifact(path);
      },
    };
  }, [kind, onOpenFile, onOpenArtifact]);
  return (
    <FrameContext value={kind}>
      <div ref={ref} className="@container grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_minmax(0,1fr)]">
        {children}
        {open ? (
          <aside className="col-start-2 row-start-2 flex w-58 min-w-0 flex-col border-s bg-background @max-[30rem]:z-10 @max-[30rem]:col-span-2 @max-[30rem]:col-start-1 @max-[30rem]:w-auto @max-[30rem]:border-s-0">
            <DocSidebar threadId={threadId} filterFocus={filterFocus} {...picks} />
          </aside>
        ) : null}
      </div>
      <SelectionActions threadId={threadId} scrollerRef={ref} />
    </FrameContext>
  );
}

/** Name of the document, its menu, refresh, and the switch for the sidebar. */
export function DocToolbar({ title, tooltip, busy, onRefresh, menu }: { title: string; tooltip?: string; busy?: boolean; onRefresh?: () => void; menu?: React.ReactNode }) {
  const t = useT();
  const kind = use(FrameContext);
  const open = useDocs((s) => s.sidebar[kind]);
  return (
    <DrawerHeader className="col-span-2 col-start-1 row-start-1 gap-0.5">
      <span className="min-w-0 flex-1 truncate text-sm" title={tooltip}>
        {title}
      </span>
      {menu ? (
        <Menu>
          <Tip label={t("thread.more")}>
            <MenuTrigger render={<Button size="icon-sm" variant="ghost-muted" aria-label={t("thread.more")} />}>
              <EllipsisVerticalIcon />
            </MenuTrigger>
          </Tip>
          <MenuPopup align="end" className="w-56">
            {menu}
          </MenuPopup>
        </Menu>
      ) : null}
      {onRefresh ? (
        <Tip label={t("changes.refresh")}>
          <Button size="icon-sm" variant="ghost-muted" aria-label={t("changes.refresh")} onClick={onRefresh}>
            {busy ? <Spinner className="size-3.5" /> : <RefreshCwIcon />}
          </Button>
        </Tip>
      ) : null}
      <Tip label={t("panel.sidebar")}>
        <Button
          size="icon-sm"
          variant="ghost-muted"
          aria-label={t("panel.sidebar")}
          aria-pressed={open}
          className={cn(open && "text-foreground")}
          onClick={() => setSidebar(kind, !open)}
        >
          <TableOfContentsIcon />
        </Button>
      </Tip>
    </DrawerHeader>
  );
}

/** The scrolling area of a document. `fill` hands the whole area to content that scrolls itself. */
export function DocBody({ fill, className, ...props }: React.ComponentProps<"div"> & { fill?: boolean }) {
  return <div data-quote-source {...props} className={cn("col-start-1 row-start-2 min-h-0 min-w-0", fill ? "overflow-hidden" : "overflow-auto", className)} />;
}
