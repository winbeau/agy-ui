import type { KeyboardEvent } from "react";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { BEE_HEIGHT, BEE_WIDTH, beeImage } from "./bee";
import type { BeeTone, Point } from "./graphModel";

const DOT: Record<Exclude<BeeTone, "quiet"> | "needs", string> = {
  active: "fill-info",
  blocked: "fill-error",
  done: "fill-success",
  needs: "fill-warning",
};

export type LabelSide = "above" | "below" | "left" | "right";

/** A bee inside an SVG, with its name beside it and its state as a dot. A press opens its conversation. */
export function GraphBee({
  name,
  label,
  labelSide = "below",
  at,
  scale,
  crown = false,
  tone,
  retired = false,
  faint = false,
  speaking = false,
  onOpen,
  onPoint,
}: {
  name: string;
  /** Null where there is no room for a name. */
  label: string | null;
  labelSide?: LabelSide;
  at: Point;
  scale: number;
  crown?: boolean;
  tone: BeeTone | "needs";
  retired?: boolean;
  faint?: boolean;
  speaking?: boolean;
  onOpen: (name: string) => void;
  /** Called with the name while the pointer or the keyboard is on the bee, and with null after. */
  onPoint?: (name: string | null) => void;
}) {
  const t = useT();
  const width = BEE_WIDTH * scale;
  const height = BEE_HEIGHT * scale;
  const beside = width / 2 + 9;
  const text = {
    above: { y: -height / 2 - 9, textAnchor: "middle" },
    below: { y: height / 2 + 14, textAnchor: "middle" },
    left: { x: -beside, y: 4, textAnchor: "end" },
    right: { x: beside, y: 4, textAnchor: "start" },
  } as const;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    onOpen(name);
  };
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={t("swarm.openMember", { name })}
      onClick={() => onOpen(name)}
      onKeyDown={onKeyDown}
      onPointerEnter={() => onPoint?.(name)}
      onPointerLeave={() => onPoint?.(null)}
      onFocus={() => onPoint?.(name)}
      onBlur={() => onPoint?.(null)}
      transform={`translate(${at.x} ${at.y})`}
      className={cn("group/bee cursor-pointer outline-none transition-opacity duration-200", faint && "opacity-25")}
    >
      <title>{`@${name}`}</title>
      <rect
        x={-width / 2 - 5}
        y={-height / 2 - 5}
        width={width + 10}
        height={height + 10}
        rx={8}
        className={cn("fill-transparent group-hover/bee:fill-muted group-focus-visible/bee:stroke-ring group-focus-visible/bee:stroke-2", speaking && "fill-info/12")}
      />
      <image href={beeImage(name, { crown, mood: retired ? "retired" : "awake" })} x={-width / 2} y={-height / 2} width={width} height={height} className="[image-rendering:pixelated]" />
      {tone === "quiet" || retired ? null : <circle cx={width / 2 + 1} cy={-height / 2 - 2} r={3} className={DOT[tone]} />}
      {label ? (
        <text {...text[labelSide]} className={cn("text-2xs", retired ? "fill-muted-foreground/60" : "fill-secondary-foreground")}>
          {label}
        </text>
      ) : null}
    </g>
  );
}
