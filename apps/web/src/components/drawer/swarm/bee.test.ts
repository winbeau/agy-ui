import { expect, it } from "vitest";
import { BEE_HEIGHT, BEE_WIDTH, beeImage, beePixels } from "./bee";

it("draws every bee on the same grid", () => {
  for (const mood of ["awake", "asleep", "retired"] as const)
    for (const crown of [true, false]) {
      const rows = beePixels(mood, crown);
      expect(rows).toHaveLength(BEE_HEIGHT);
      expect(rows.filter((row) => row.length !== BEE_WIDTH)).toEqual([]);
    }
});

it("gives a member the same bee and tells members, moods and the coordinator apart", () => {
  const images = [beeImage("board-view"), beeImage("core-reader"), beeImage("board-view", { mood: "asleep" }), beeImage("board-view", { mood: "retired" }), beeImage("lead", { crown: true })];
  expect(new Set(images).size).toBe(images.length);
  expect(beeImage("board-view")).toBe(images[0]);
  expect(images.join()).not.toContain("undefined");
});
