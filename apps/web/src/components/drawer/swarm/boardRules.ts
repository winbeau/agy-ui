import type { SwarmMessage } from "~/api/types";
import { boardTime } from "~/lib/swarm";

export const EVERYONE = "all";

/** The same name keeps the same colour in every swarm. Hues are 15° apart so neighbours stay distinct. */
export function nameHue(name: string) {
  let hash = 2166136261;
  for (let index = 0; index < name.length; index += 1) hash = Math.imul(hash ^ name.charCodeAt(index), 16777619);
  return ((hash >>> 0) % 24) * 15;
}

export function initialOf(name: string) {
  return /[\p{L}\p{N}]/u.exec(name)?.[0].toUpperCase() ?? "?";
}

/** The core reports every `@word`, so package scopes and CSS rules are dropped here. A message to
 * everyone needs no further names. */
export function recipientsOf(mentions: readonly string[], author: string, names: ReadonlySet<string>) {
  if (mentions.includes(EVERYONE)) return [EVERYONE];
  return mentions.filter((name) => name !== author && names.has(name));
}

/** For each message, its time when it opens a new day, otherwise null. A board that starts today
 * needs no heading for it. */
export function dayBreaks(messages: readonly SwarmMessage[], now: number): (number | null)[] {
  let day = new Date(now).toDateString();
  return messages.map((message) => {
    const time = boardTime(message.time);
    if (time === null) return null;
    const next = new Date(time).toDateString();
    if (next === day) return null;
    day = next;
    return time;
  });
}

export function countAfter(messages: readonly SwarmMessage[], seq: number) {
  let count = 0;
  for (let index = messages.length - 1; index >= 0 && messages[index]!.seq > seq; index -= 1) count += 1;
  return count;
}

const NARROW_LINE = 40;

/** Whether text could take more than `lines` lines in the narrowest panel. Text that could not is
 * never measured. */
export function mayExceed(text: string, lines: number) {
  let used = 0;
  for (const line of text.split("\n")) {
    used += Math.max(1, Math.ceil(line.length / NARROW_LINE));
    if (used > lines) return true;
  }
  return false;
}

/** Characters a line holds in the widest panel, generously. */
const WIDE_LINE = 130;
/** Lines drawn below the fold, so that the fade never meets the end of the text. */
const SPARE_LINES = 4;

/** The part of a long text that `lines` lines can show, or null when it is about all of it. Drawing
 * whole reports that nobody has opened is what makes a long board slow. */
export function startOf(text: string, lines: number): string | null {
  let left = lines + SPARE_LINES;
  let at = 0;
  while (at < text.length) {
    const newline = text.indexOf("\n", at);
    const end = newline < 0 ? text.length : newline;
    const length = end - at;
    if (text.slice(at, end).trim()) {
      const needed = Math.max(1, Math.ceil(length / WIDE_LINE));
      if (needed >= left) {
        const limit = at + Math.min(length, left * WIDE_LINE);
        const space = text.lastIndexOf(" ", limit);
        const cut = limit === end || space <= at ? limit : space;
        return text.length - cut > WIDE_LINE ? text.slice(0, cut) : null;
      }
      left -= needed;
    }
    at = end + 1;
  }
  return null;
}

/** First index in [0, count) whose bottom edge lies below `edge`, for rows laid out in order. */
export function firstBelow(count: number, bottomOf: (index: number) => number, edge: number) {
  let low = 0;
  let high = count;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (bottomOf(middle) > edge) high = middle;
    else low = middle + 1;
  }
  return low;
}
