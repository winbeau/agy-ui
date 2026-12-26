import { useMemo } from "react";
import type { SwarmMember, SwarmMessage } from "~/api/types";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { GraphBee } from "./GraphBee";
import { mentionEdges, type Point, wrapText } from "./graphModel";
import { isCoordinator } from "./overviewModel";

const ROOM_PER_BEE = 62;
const MIN_RADIUS = 130;

/** Who calls on whom: members on a circle, joined by arcs that grow heavier with every mention. */
export function MentionMap({ members, messages, shown, onOpen }: { members: SwarmMember[]; messages: SwarmMessage[]; shown: number | null; onOpen: (name: string) => void }) {
  const t = useT();
  const all = useMemo(() => mentionEdges(messages, new Set(members.map((member) => member.name))), [members, messages]);
  /** Members keep their places while a replay runs. */
  const ring = useMemo(() => {
    const active = new Set(all.flatMap((edge) => [edge.from, edge.to]));
    return members.filter((member) => active.has(member.name) || (!member.killed && member.lastPost));
  }, [all, members]);
  const edges = useMemo(() => (shown === null ? all : mentionEdges(messages.slice(0, shown), new Set(members.map((member) => member.name)))), [all, members, messages, shown]);
  const current = shown ? messages[shown - 1] : undefined;

  const radius = Math.max(MIN_RADIUS, (ring.length * ROOM_PER_BEE) / (2 * Math.PI));
  const places = new Map<string, Point>(
    ring.map((member, index) => {
      const angle = (index / Math.max(1, ring.length)) * 2 * Math.PI - Math.PI / 2;
      return [member.name, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius }];
    }),
  );
  const heaviest = Math.max(1, ...edges.map((edge) => edge.count));
  const present = new Set(edges.flatMap((edge) => [edge.from, edge.to]));
  const reach = radius + 44;

  if (ring.length === 0) return <p className="py-10 text-center text-sm text-muted-foreground">{t("swarm.noMessages")}</p>;
  return (
    <svg role="group" aria-label={t("swarm.mentions")} viewBox={`${-reach} ${-reach} ${reach * 2} ${reach * 2}`} style={{ maxWidth: reach * 2 }} className="mx-auto block w-full font-sans">
      <defs>
        <marker id="swarm-mentions" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto">
          <path d="M0 0L8 4L0 8Z" className="fill-muted-foreground" />
        </marker>
      </defs>
      {edges.map(({ from, to, count }) => {
        const a = places.get(from)!;
        const b = places.get(to)!;
        const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const inset = { x: ((b.x - a.x) / length) * 24, y: ((b.y - a.y) / length) * 24 };
        /** Bends to one side, so the arcs of a pair that call on each other stay apart. */
        const bend = { x: (a.x + b.x) / 2 - (b.y - a.y) * 0.12, y: (a.y + b.y) / 2 + (b.x - a.x) * 0.12 };
        const now = current?.agent === from && current.mentions.includes(to);
        return (
          <path
            key={`${from} ${to}`}
            d={`M${a.x + inset.x} ${a.y + inset.y}Q${bend.x} ${bend.y} ${b.x - inset.x} ${b.y - inset.y}`}
            strokeWidth={1 + (count / heaviest) * 3}
            strokeLinecap="round"
            markerEnd="url(#swarm-mentions)"
            className={cn("fill-none", now ? "stroke-info" : "stroke-foreground/25")}
          >
            <title>{`@${from} → @${to} · ${count}`}</title>
          </path>
        );
      })}
      {ring.map((member) => (
        <GraphBee
          key={member.name}
          name={member.name}
          label={wrapText(member.name, 12, 1)[0]!}
          at={places.get(member.name)!}
          scale={2}
          crown={isCoordinator(member)}
          tone="quiet"
          retired={member.killed}
          faint={shown !== null && !present.has(member.name) && current?.agent !== member.name}
          speaking={current?.agent === member.name}
          onOpen={onOpen}
        />
      ))}
    </svg>
  );
}
