import { expect, it, vi } from "vitest";
import type { SwarmArtifactResult } from "~/api/types";
import { ContentCache } from "./contentCache";

const content = (length: number): SwarmArtifactResult => ({ relPath: "a", mime: "text/plain", text: "x".repeat(length), base64: null, sizeBytes: length });

it("reads a key once and drops the least recently used beyond the limit", async () => {
  const cache = new ContentCache(100);
  const load = vi.fn(async () => content(40));
  await Promise.all([cache.read("a", load), cache.read("a", load)]);
  expect(load).toHaveBeenCalledTimes(1);
  await cache.read("b", load);
  await cache.read("a", load);
  await cache.read("c", load);
  expect(["a", "b", "c"].map((key) => cache.has(key))).toEqual([true, false, true]);
});

it("keeps the newest even when it alone is over the limit, and forgets failures", async () => {
  const cache = new ContentCache(10);
  await cache.read("big", async () => content(50));
  expect(cache.has("big")).toBe(true);
  await expect(cache.read("bad", () => Promise.reject(new Error("no")))).rejects.toThrow("no");
  expect(cache.has("bad")).toBe(false);
});
