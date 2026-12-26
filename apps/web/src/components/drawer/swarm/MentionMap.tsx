import { useMemo, useState } from "react";
import type { SwarmMember, SwarmMessage } from "~/api/types";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { GraphBee, type LabelSide } from "./GraphBee";
import { mentionPairs, type Point, wrapText } from "./graphModel";
import { isCoordinator } from "./overviewModel";

const ROOM_PER_BEE = 60;
const MIN_RADIUS = 120;
/** Room around the circle for the bees and their names. */
const MARGIN = { x: 108, y: 44 };
/** Lines start this far from the middle of a bee. */
const INSET = 25;
/** How far lines bend towards the middle of the circle, which keeps them off the bees between. */
const PULL = 0.42;

function towards(from: Point, to: Point, distance: number): Point {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return { x: from.x + ((to.x - from.x) / length) * distance, y: from.y + ((to.y - from.y) / length) * distance };
}

function curve(a: Point, b: Point) {
  const bend = { x: ((a.x + b.x) / 2) * PULL, y: ((a.y + b.y) / 2) * PULL };
  const start = towards(a, bend, INSET);
  const end = towards(b, bend, INSET);
  return `M${start.x.toFixed(1)} ${start.y.toFixed(1)}Q${bend.x.toFixed(1)} ${bend.y.toFixed(1)} ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
}

/** Names stand outside the circle, where no line runs. */
function labelSide(angle: number): LabelSide {
  if (Math.abs(Math.cos(angle)) < 0.3) return Math.sin(angle) < 0 ? "above" : "below";
  return Math.cos(angle) < 0 ? "left" : "right";
}

/** Who calls on whom: members on a circle, joined by lines that grow heavier with every mention.
 * Pointing at a member leaves only its own lines. */
export function MentionMap({ members, messages, shown, onOpen }: { members: SwarmMember[]; messages: SwarmMessage[]; shown: number | null; onOpen: (name: string) => void }) {
  const t = useT();
  const names = useMemo(() => new Set(members.map((member) => member.name)), [members]);
  const all = useMemo(() => mentionPairs(messages, names), [messages, names]);
  /** Members keep their places while a replay runs. */
  const ring = useMemo(() => {
    const active = new Set(all.flatMap((pair) => [pair.a, pair.b]));
    return members.filter((member) => active.has(member.name) || (!member.killed && member.lastPost));
  }, [all, members]);
  const pairs = useMemo(() => (shown === null ? all : mentionPairs(messages.slice(0, shown), names)), [all, messages, names, shown]);
  const [pointed, setPointed] = useState<string | null>(null);
  const current = shown ? messages[shown - 1] : undefined;

  const radius = Math.max(MIN_RADIUS, (ring.length * ROOM_PER_BEE) / (2 * Math.PI));
  const places = new Map(
    ring.map((member, index) => {
      const angle = (index / Math.max(1, ring.length)) * 2 * Math.PI - Math.PI / 2;
      return [member.name, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius, side: labelSide(angle) }];
    }),
  );
  const heaviest = Math.max(1, ...pairs.map((pair) => pair.count));
  const present = new Set(pairs.flatMap((pair) => [pair.a, pair.b]));
  const width = 2 * (radius + MARGIN.x);
  const height = 2 * (radius + MARGIN.y);

  if (ring.length === 0) return <p className="py-10 text-center text-sm text-muted-foreground">{t("swarm.noMessages")}</p>;

  const lines = pairs.map((pair) => {
    const { a, b } = pair;
    const spoken = !!current && ((current.agent === a && current.mentions.includes(b)) || (current.agent === b && current.mentions.includes(a)));
    return { ...pair, lit: pointed ? pointed === a || pointed === b : spoken };
  });
  const partners = new Set(lines.flatMap(({ a, b, lit }) => (lit ? [a, b] : [])));
  const quiet = pointed !== null || partners.size > 0;
  return (
    <svg
      role="group"
      aria-label={t("swarm.mentions")}
      viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`}
      style={{ maxWidth: width }}
      className="mx-auto block w-full font-sans"
    >
      {lines
        .toSorted((left, right) => Number(left.lit) - Number(right.lit))
        .map(({ a, b, count, fromA, fromB, lit }) => (
          <path
            key={`${a} ${b}`}
            d={curve(places.get(a)!, places.get(b)!)}
            strokeWidth={1 + (count / heaviest) * 2.5}
            strokeLinecap="round"
            strokeOpacity={lit ? 0.8 : (0.14 + (count / heaviest) * 0.3) * (quiet ? 0.4 : 1)}
            className={cn("fill-none transition-[stroke-opacity] duration-150", lit ? "stroke-info" : "stroke-foreground")}
          >
            <title>{[fromA && `@${a} → @${b} · ${fromA}`, fromB && `@${b} → @${a} · ${fromB}`].filter(Boolean).join("\n")}</title>
          </path>
        ))}
      {ring.map(({ name, killed, ...member }) => {
        const { side, ...at } = places.get(name)!;
        const absent = shown !== null && !present.has(name) && current?.agent !== name;
        return (
          <GraphBee
            key={name}
            name={name}
            label={wrapText(name, 16, 1)[0]!}
            labelSide={side}
            at={at}
            scale={2}
            crown={isCoordinator({ name, killed, ...member })}
            tone="quiet"
            retired={killed}
            faint={absent || (pointed !== null && pointed !== name && !partners.has(name))}
            speaking={current?.agent === name}
            onOpen={onOpen}
            onPoint={setPointed}
          />
        );
      })}
    </svg>
  );
}
