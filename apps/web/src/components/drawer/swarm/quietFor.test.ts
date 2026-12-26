import { expect, it } from "vitest";
import type { Translate } from "~/i18n";
import { quietFor } from "./quietFor";

const t: Translate = (key, vars) => `${vars?.n}${key.at("time.".length)}`;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

it("tells a length of time in its largest unit", () => {
  const after = (ms: number) => quietFor(1_000, t, 1_000 + ms);
  expect([0, 5 * MINUTE, 150 * MINUTE, 3 * DAY, 21 * DAY, 70 * DAY].map(after)).toEqual([null, "5m", "2h", "3d", "3w", "10w"]);
});
