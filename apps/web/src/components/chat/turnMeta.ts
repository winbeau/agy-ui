import type { Item } from "~/api/types";
import type { Translate } from "~/i18n";
import { relativeTime } from "~/lib/format";

export type TurnMeta = { startedAt: number | null; changed: boolean };

/** When each turn began, and whether it ran with another model or effort than the one before. */
export function turnMeta(items: Item[]) {
  const meta = new Map<string, TurnMeta>();
  let startedAt: number | null = null;
  let model: string | null = null;
  let effort: string | null = null;
  for (const item of items) {
    if (item.type === "user_message") startedAt ??= item.ts;
    if (item.type !== "turn_end") continue;
    const run = item.run;
    const differs = (now: string | null | undefined, before: string | null) => !!now && !!before && now !== before;
    meta.set(item.id, {
      startedAt: startedAt ?? (item.ts != null && item.durationMs != null ? item.ts - item.durationMs : null),
      changed: differs(run?.model, model) || differs(run?.effort, effort),
    });
    model = run?.model ?? model;
    effort = run?.effort ?? effort;
    startedAt = null;
  }
  return meta;
}

/** When the item after each one began, where both belong to the same turn and that time is recorded. */
export function followingTimes(items: Item[]) {
  const times = new Map<string, number>();
  const seenTurnIds = new Set<string>();
  items.forEach((item, index) => {
    if (item.type === "user_message" && item.turnId) seenTurnIds.add(item.turnId);
    const next = items[index + 1];
    if (!next || next.ts === null || item.type === "turn_end") return;
    if (next.type === "user_message" && (!next.turnId || !seenTurnIds.has(next.turnId))) return;
    if (item.turnId && next.turnId && item.turnId !== next.turnId) return;
    times.set(item.id, next.ts);
  });
  return times;
}

/** Null when the times cannot tell: one is missing, or history stamped both with the same moment. */
export function elapsed(from: number | null, to: number | undefined) {
  return from === null || to === undefined || to <= from ? null : Math.max(1000, to - from);
}

const OLDEST_RELATIVE_MS = 28 * 86_400_000;

/** `5m ago`; `just now` and the plain date that relativeTime gives for old times stand on their own. */
export function agoText(ts: number, t: Translate, now: number, locale?: string) {
  const time = relativeTime(ts, t, now, locale);
  if (time === t("time.now")) return t("time.justNow");
  if (now - ts > OLDEST_RELATIVE_MS && time === new Date(ts).toLocaleDateString(locale, { month: "short", day: "numeric" })) return time;
  return t("time.ago", { time });
}
