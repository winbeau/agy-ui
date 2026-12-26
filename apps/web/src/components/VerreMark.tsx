import { cn } from "~/lib/utils";

/** Exact 6x5 pixel-art Antigravity CLI logo (1:1.27 terminal block proportion). */
export function VerreMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 600 635"
      shapeRendering="crispEdges"
      aria-hidden
      className={cn("shrink-0", className)}
    >
      <rect x="200" y="0" width="100" height="127" fill="#F1912D" />
      <rect x="300" y="0" width="100" height="127" fill="#F07236" />
      <rect x="100" y="127" width="100" height="127" fill="#9DC244" />
      <rect x="200" y="127" width="100" height="127" fill="#E2993D" />
      <rect x="300" y="127" width="100" height="127" fill="#F67933" />
      <rect x="400" y="127" width="100" height="127" fill="#EF5342" />
      <rect x="100" y="254" width="100" height="127" fill="#7BC250" />
      <rect x="200" y="254" width="100" height="127" fill="#5BA88F" />
      <rect x="300" y="254" width="100" height="127" fill="#746FC3" />
      <rect x="400" y="254" width="100" height="127" fill="#985CA7" />
      <rect x="100" y="381" width="100" height="127" fill="#61C27D" />
      <rect x="400" y="381" width="100" height="127" fill="#497FE9" />
      <rect x="0" y="508" width="100" height="127" fill="#67B9F3" />
      <rect x="100" y="508" width="100" height="127" fill="#64B5F6" />
      <rect x="400" y="508" width="100" height="127" fill="#3783F9" />
      <rect x="500" y="508" width="100" height="127" fill="#3C85FB" />
    </svg>
  );
}
