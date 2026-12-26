import { useMemo } from "react";
import type { SwarmMember, SwarmMessage } from "~/api/types";
import { useT } from "~/i18n";
import { memberState } from "~/lib/swarm";
import { cn } from "~/lib/utils";
import { EVERYONE, recipientsOf } from "./boardRules";
import { GraphBee } from "./GraphBee";
import { cellCentres, cellOutline, HEX_HEIGHT, HEX_RADIUS, hiveFrame, type Point, seats, waitingOn, wrapText } from "./graphModel";
import { isCoordinator, type SwarmOverview } from "./overviewModel";

const PAD = 6;
const HOME: Point = { x: 0, y: 0 };
const NAME_WIDTH = 9;

/** One cell for the coordinator and one around it for each thread, with the members at work inside.
 * A cell's outline fills clockwise as its tasks are done. */
export function HiveMap({
  members,
  messages,
  model,
  shown,
  playing,
  onOpen,
}: {
  members: SwarmMember[];
  messages: SwarmMessage[];
  model: SwarmOverview;
  shown: number | null;
  playing: boolean;
  onOpen: (name: string) => void;
}) {
  const t = useT();
  const { cells, done, total, current } = useMemo(() => hiveFrame(model, members, messages, shown), [model, members, messages, shown]);
  const waits = useMemo(() => (shown === null ? waitingOn(model, members, messages) : []), [model, members, messages, shown]);
  const centres = useMemo(() => cellCentres(cells.length), [cells.length]);
  const lead = members.find(isCoordinator);

  const places = new Map<string, Point>();
  if (lead) places.set(lead.name, HOME);
  const layout = cells.map((cell, index) => {
    const centre = centres[index]!;
    const { seats: spots, hidden } = seats(cell.bees.length);
    const bees = spots.map((spot, seat) => {
      const bee = cell.bees[seat]!;
      const at = { x: centre.x + spot.x, y: centre.y + spot.y };
      places.set(bee.name, at);
      return { bee, at, scale: spot.scale };
    });
    return { cell, centre, bees, hidden };
  });

  const xs = [HOME, ...centres].map((centre) => centre.x);
  const ys = [HOME, ...centres].map((centre) => centre.y);
  const left = Math.min(...xs) - HEX_RADIUS - PAD;
  const top = Math.min(...ys) - HEX_HEIGHT / 2 - PAD;
  const width = Math.max(...xs) + HEX_RADIUS + PAD - left;
  const height = Math.max(...ys) + HEX_HEIGHT / 2 + PAD - top;

  const names = new Set([...places.keys(), EVERYONE]);
  const from = current ? places.get(current.agent) : undefined;
  const beams = current && from ? recipientsOf(current.mentions, current.agent, names).flatMap((name) => (name === EVERYONE ? [...places.keys()].filter((other) => other !== current.agent) : [name])) : [];
  const needsYou = shown === null && model.needs.length > 0;

  return (
    <>
      <svg role="group" aria-label={t("swarm.hive")} viewBox={`${left} ${top} ${width} ${height}`} style={{ maxWidth: width }} className="mx-auto block w-full font-sans">
        <defs>
          <marker id="swarm-waits-on" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0 0L8 4L0 8Z" className="fill-warning" />
          </marker>
        </defs>
        <Cell centre={HOME} share={total ? done / total : 0} />
        {layout.map(({ cell, centre }) => (
          <Cell key={cell.thread.id} centre={centre} share={cell.thread.tasks.length ? cell.done / cell.thread.tasks.length : cell.thread.state === "done" && shown === null ? 1 : 0} />
        ))}
        {beams.map((name) => {
          const to = places.get(name)!;
          return (
            <line
              key={`${current!.seq}:${name}`}
              x1={from!.x}
              y1={from!.y}
              x2={to.x}
              y2={to.y}
              strokeLinecap="round"
              className={cn("stroke-info/50 stroke-[1.5]", playing && "transition-opacity duration-300 motion-safe:starting:opacity-0")}
            />
          );
        })}
        {waits.map(({ from: name, to }) => {
          const a = places.get(name);
          const b = places.get(to);
          if (!a || !b) return null;
          const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          const inset = Math.min(26, length / 3);
          const x = ((b.x - a.x) / length) * inset;
          const y = ((b.y - a.y) / length) * inset;
          return <line key={`${name}:${to}`} x1={a.x + x} y1={a.y + y} x2={b.x - x} y2={b.y - y} strokeDasharray="4 3" markerEnd="url(#swarm-waits-on)" className="stroke-warning stroke-[1.5]" />;
        })}
        {layout.map(({ cell, centre, bees, hidden }) => {
          const title = wrapText(cell.thread.title ?? t("swarm.other"), 17, 2);
          const first = centre.y - HEX_HEIGHT / 2 + (title.length > 1 ? 20 : 24);
          return (
            <g key={cell.thread.id}>
              <title>{cell.thread.title ?? t("swarm.other")}</title>
              {title.map((line, index) => (
                <text key={index} x={centre.x} y={first + index * 14} textAnchor="middle" className="fill-foreground text-xs font-semibold">
                  {line}
                </text>
              ))}
              {cell.thread.tasks.length > 0 ? (
                <text x={centre.x} y={first + title.length * 14 + 1} textAnchor="middle" className="fill-muted-foreground text-2xs tabular-nums">
                  {cell.done}/{cell.thread.tasks.length}
                </text>
              ) : null}
              {bees.map(({ bee, at, scale }) => (
                <GraphBee
                  key={bee.name}
                  name={bee.name}
                  label={scale === 1 ? wrapText(bee.name, NAME_WIDTH, 1)[0]! : null}
                  at={at}
                  scale={2.25 * scale}
                  tone={bee.tone}
                  retired={bee.retired}
                  faint={!bee.present}
                  speaking={current?.agent === bee.name}
                  onOpen={onOpen}
                />
              ))}
              {hidden > 0 ? (
                <text x={centre.x} y={centre.y + HEX_HEIGHT / 2 - 8} textAnchor="middle" className="fill-muted-foreground text-2xs">
                  +{hidden}
                </text>
              ) : null}
            </g>
          );
        })}
        {lead ? (
          <>
            <GraphBee
              name={lead.name}
              label={null}
              at={{ x: 0, y: -10 }}
              scale={3.5}
              crown
              tone={needsYou ? "needs" : shown === null && memberState(lead) === "working" ? "active" : "quiet"}
              speaking={current?.agent === lead.name}
              onOpen={onOpen}
            />
            <text y={44} textAnchor="middle" className="fill-foreground text-xs font-semibold">
              {t("swarm.coordinator")}
            </text>
            {needsYou ? (
              <text y={59} textAnchor="middle" className="fill-warning text-2xs font-medium">
                {t("swarm.needsYou")}
              </text>
            ) : null}
          </>
        ) : null}
      </svg>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <Key label={t("swarm.legendDone")} className="stroke-success" />
        <Key label={t("swarm.legendMessage")} className="stroke-info/60" />
        <Key label={t("swarm.legendWaiting")} className="stroke-warning" arrow />
      </div>
    </>
  );
}

function Cell({ centre, share }: { centre: Point; share: number }) {
  const outline = cellOutline(centre);
  return (
    <>
      <path d={outline} className={cn("stroke-border", share >= 1 ? "fill-success/9" : "fill-card")} />
      {share > 0 ? <path d={outline} pathLength={1} strokeDasharray={`${Math.min(1, share)} 1`} strokeLinecap="round" strokeLinejoin="round" className="fill-none stroke-success stroke-[2.5]" /> : null}
    </>
  );
}

function Key({ label, className, arrow = false }: { label: string; className: string; arrow?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <svg aria-hidden width="24" height="8" viewBox="0 0 24 8" className={cn("shrink-0 fill-none stroke-[1.5]", className)}>
        <path d={arrow ? "M0 4H17" : "M0 4H18"} strokeDasharray={arrow ? "3 2" : undefined} />
        {arrow ? <path d="M17 1L23 4L17 7Z" className="fill-warning stroke-none" /> : null}
      </svg>
      {label}
    </span>
  );
}
