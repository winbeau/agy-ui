import { nameHue } from "./boardRules";

export const BEE_WIDTH = 16;
export const BEE_HEIGHT = 12;

/** One letter per pixel; the colours follow from the member's hue. */
const BODY = [
  "................",
  "..a..a...ww.ww..",
  "...a..a.wwvwwv..",
  "....oooowwvwwvo.",
  "...obbbsswwbsso.",
  "..oblbbssbbbssbo",
  "..oebbbssbbbssbo",
  "..oebbbssbbbssbt",
  "..odbbbssbbbssdo",
  "...oddbssdddsso.",
  "....oooooooooo..",
  ".....k..k..k....",
];

const CROWN = ["...c.c.c........", "...ccccc.ww.ww..", "...cccccwwvwwv.."];
/** Eyes shut and feelers down, with a small z over the head. */
const ASLEEP: Record<number, string> = {
  0: "zz..............",
  1: ".z...a...ww.ww..",
  2: ".zz...a.wwvwwv..",
  6: "..obbbbssbbbssbo",
  7: "..osbbbssbbbssbt",
};

export type BeeMood = "awake" | "asleep" | "retired";

export function beePixels(mood: BeeMood, crown: boolean) {
  return BODY.map((row, index) => (mood === "asleep" && ASLEEP[index]) || (crown && CROWN[index]) || row);
}

function palette(hue: number, grey: boolean): Record<string, string> {
  const tone = (saturation: number, light: number, at = hue) => `hsl(${at} ${grey ? 0 : saturation}% ${grey ? Math.min(92, light * 0.45 + 48) : light}%)`;
  // The outline and stripes are mid tones, so that they show on a dark panel too.
  return {
    o: tone(45, 40),
    k: tone(45, 40),
    a: tone(45, 40),
    t: tone(45, 40),
    s: tone(48, 25),
    b: tone(78, 58),
    l: tone(95, 82),
    d: tone(62, 42),
    e: tone(20, 10),
    w: tone(55, 84, 212),
    v: tone(35, 68, 212),
    c: tone(90, 58, 45),
    z: tone(12, 60, 220),
  };
}

const COORDINATOR_HUE = 38;
const cache = new Map<string, string>();

/** The member's bee as an image address. A run of equal pixels is one rectangle, and each bee is
 * drawn once for the life of the window. */
export function beeImage(name: string, { mood = "awake", crown = false }: { mood?: BeeMood; crown?: boolean } = {}) {
  const hue = crown ? COORDINATOR_HUE : nameHue(name);
  const key = `${hue}:${mood}:${crown}`;
  const known = cache.get(key);
  if (known) return known;
  const colours = palette(hue, mood === "retired");
  const paths = new Map<string, string>();
  beePixels(mood, crown).forEach((row, y) => {
    for (const { 0: run, index } of row.matchAll(/([^.])\1*/g)) paths.set(run[0]!, `${paths.get(run[0]!) ?? ""}M${index} ${y}h${run.length}v1h-${run.length}z`);
  });
  const drawing = [...paths].map(([letter, path]) => `<path fill="${colours[letter]}" d="${path}"/>`).join("");
  const image = `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${BEE_WIDTH}" height="${BEE_HEIGHT}" viewBox="0 0 ${BEE_WIDTH} ${BEE_HEIGHT}" shape-rendering="crispEdges">${drawing}</svg>`,
  )}`;
  cache.set(key, image);
  return image;
}
