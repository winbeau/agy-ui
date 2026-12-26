/** Characters sent to the shell in one message. */
const CHUNK = 16_384;

/** Splits what goes to the shell next from the rest, never inside a surrogate pair. */
export function takeInput(input: string, size = CHUNK): [chunk: string, rest: string] {
  if (input.length <= size) return [input, ""];
  const splitsPair = /[\ud800-\udbff]/.test(input[size - 1]!);
  const end = splitsPair ? size - 1 : size;
  return [input.slice(0, end), input.slice(end)];
}

export function decodeBytes(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

/** Selected output as text to quote: xterm fills short rows with spaces. Null when nothing is left. */
export function quotableOutput(selected: string): string | null {
  const text = selected.replace(/[^\S\n]+$/gm, "").replace(/^\n+|\n+$/g, "");
  return text || null;
}

/** Where a selection lies in the panel. */
export interface SelectionBox {
  /** The end of its last row. */
  x: number;
  top: number;
  bottom: number;
}

type Size = { width: number; height: number };
const PILL_GAP = 6;
const PILL_EDGE = 12;

/** Puts the buttons for a selection under its end, or above it where there is no room, and always
 * inside the panel. */
export function pillSpot({ x, top, bottom }: SelectionBox, pill: Size, panel: Size): { left: number; top: number } {
  const clamp = (value: number, size: number, limit: number) => Math.max(PILL_EDGE, Math.min(value, limit - size - PILL_EDGE));
  const fitsBelow = bottom + PILL_GAP + pill.height <= panel.height - PILL_EDGE;
  return {
    left: clamp(x - pill.width / 2, pill.width, panel.width),
    top: clamp(fitsBelow ? bottom + PILL_GAP : top - PILL_GAP - pill.height, pill.height, panel.height),
  };
}

export interface TextLink {
  url: string;
  start: number;
  /** After the last character. */
  end: number;
}

const URL_PATTERN = /https?:\/\/[^\s"'<>`{}|\\^\u3000-\u303f\uff00-\uffef]+/gi;
const PAIRS: Record<string, string> = { ")": "(", "]": "[" };

/** Web addresses in a line of output, without the punctuation of the sentence around them. */
export function findLinks(text: string): TextLink[] {
  return [...text.matchAll(URL_PATTERN)].flatMap(({ 0: match, index: start }) => {
    let url = match;
    for (;;) {
      const last = url.at(-1)!;
      const opener = PAIRS[last];
      if (/[.,;:!?*]/.test(last) || (opener && url.split(last).length > url.split(opener).length)) url = url.slice(0, -1);
      else break;
    }
    return URL.canParse(url) ? [{ url, start, end: start + url.length }] : [];
  });
}
