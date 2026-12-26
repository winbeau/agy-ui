import { useEffect, useMemo, useRef, useState } from "react";
import { isSwarmLive } from "~/lib/swarm";
import { useStore } from "~/state/store";
import { ContextMenu } from "../ui/overlay";
import { ProjectRow } from "./ProjectRow";
import { ProjectMenuItems, ThreadMenuItems } from "./RowMenus";
import { EmptyRow, HeadingRow, LoadAllRow, MoreRow, SubgroupRow } from "./SectionRows";
import { rowClock, rowHeight, rowOffsets, rowRange, type SidebarRow } from "./sidebarModel";
import { SwarmErrorRow, SwarmRow } from "./SwarmRow";
import { ThreadRow } from "./ThreadRow";

const OVERSCAN = 480;
/** Scrolling only renders again once it has moved this far, well inside the overscan. */
const SCROLL_STEP = 256;

type MenuRow = Extract<SidebarRow, { kind: "thread" | "project" }>;

/** Reports the menu as open for as long as it is on screen, so its row stays highlighted. */
function RowMenu({ row, onShown }: { row: MenuRow; onShown: (key: string | null) => void }) {
  useEffect(() => {
    onShown(row.key);
    return () => onShown(null);
  }, [row.key, onShown]);
  return row.kind === "thread" ? <ThreadMenuItems thread={row.thread} /> : <ProjectMenuItems project={row.project} />;
}

/** The sidebar can hold hundreds of projects and threads; only the rows near the viewport are
 * rendered. Every row has a known height, so offsets are exact, and all rows share one menu, for a
 * right click, a long press and their ⋮ button. */
export function VirtualRows({
  rows,
  now,
  activeId,
  activeSwarm,
  onMore,
  onToggleChildren,
}: {
  rows: SidebarRow[];
  now: number;
  activeId: string | null;
  activeSwarm: string | null;
  onMore: (path: string, step: number) => void;
  onToggleChildren: (threadId: string, open: boolean) => void;
}) {
  const unread = useStore((s) => s.unreadCompleted);
  const attaching = useStore((s) => s.attaching);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 800 });
  const [pressed, setPressed] = useState<MenuRow | null>(null);
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const offsets = useMemo(() => rowOffsets(rows), [rows]);

  const measure = () => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const top = Math.floor(scroller.scrollTop / SCROLL_STEP) * SCROLL_STEP;
    const height = scroller.clientHeight;
    setView((current) => (current.top === top && current.height === height ? current : { top, height }));
  };
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(scrollerRef.current!);
    return () => observer.disconnect();
  }, []);

  const pick = (event: (React.MouseEvent | React.TouchEvent) & { preventBaseUIHandler?: () => void }) => {
    const key = (event.target as Element).closest<HTMLElement>("[data-row]")?.dataset.row;
    const row = rows.find((candidate) => candidate.key === key);
    if (row?.kind === "thread" || (row?.kind === "project" && row.project.path !== "")) setPressed(row);
    else event.preventBaseUIHandler?.();
  };

  // A list that just got shorter is scrolled back by the browser only after this render.
  const top = Math.min(view.top, Math.max(0, offsets.at(-1)! - view.height));
  const [start, end] = rowRange(offsets, top - OVERSCAN, top + SCROLL_STEP + view.height + OVERSCAN);
  return (
    <div ref={scrollerRef} data-sidebar-scroller onScroll={measure} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto ps-2 pt-1 pb-2">
      <ContextMenu content={() => (pressed ? <RowMenu row={pressed} onShown={setMenuKey} /> : null)}>
        {/* As wide as the sidebar less 8px on both sides, whether or not the scrollbar takes room. */}
        <div onContextMenu={pick} onTouchStart={pick} className="w-[calc(100cqw-16px)]" style={{ height: offsets.at(-1) }}>
          <div style={{ transform: `translateY(${offsets[start]}px)` }}>
            {rows.slice(start, end).map((row) => (
              <div key={row.key} data-row={row.key} style={{ height: rowHeight(row), paddingTop: row.gap }}>
                {row.kind === "thread" ? (
                  <ThreadRow
                    thread={row.thread}
                    clock={rowClock(row.thread.updatedAt, now)}
                    active={row.thread.id === activeId}
                    unread={!!unread[row.thread.id]}
                    attaching={!!attaching[row.thread.id]}
                    menuOpen={row.key === menuKey}
                    indent={row.indent}
                    context={row.context}
                    parentId={row.parentId}
                    childrenOpen={row.childrenOpen}
                    onToggleChildren={onToggleChildren}
                  />
                ) : row.kind === "project" ? (
                  <ProjectRow
                    project={row.project}
                    suffix={row.suffix}
                    collapsed={row.collapsed}
                    status={row.status}
                    menuOpen={row.key === menuKey}
                  />
                ) : row.kind === "heading" ? (
                  <HeadingRow heading={row.heading} count={row.count} open={row.open} status={row.status} />
                ) : row.kind === "more" ? (
                  <MoreRow path={row.path} step={row.step} indent={row.indent} onMore={onMore} />
                ) : row.kind === "swarm" ? (
                  <SwarmRow
                    swarm={row.swarm}
                    live={isSwarmLive(row.swarm, now)}
                    clock={rowClock(row.swarm.updatedAt, now)}
                    active={row.swarm.sessionId === activeSwarm}
                  />
                ) : row.kind === "swarmError" ? (
                  <SwarmErrorRow message={row.message} />
                ) : row.kind === "subgroup" ? (
                  <SubgroupRow group={row.group} count={row.count} open={row.open} />
                ) : row.kind === "loadall" ? (
                  <LoadAllRow />
                ) : (
                  <EmptyRow text={row.text} indent={row.indent} />
                )}
              </div>
            ))}
          </div>
        </div>
      </ContextMenu>
    </div>
  );
}
