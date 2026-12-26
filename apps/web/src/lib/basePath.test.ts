import { expect, it } from "vitest";
import { withBase, withoutBase } from "./basePath";

const demo = "/agy-ui/demo/";

it("leaves addresses alone when the app is served from the root", () => {
  for (const path of ["/", "/new", "/t/antigravity%3Aa1", "/sw.js"]) {
    expect(withBase(path)).toBe(path);
    expect(withoutBase(path)).toBe(path);
  }
});

it("moves addresses into the folder the app is served from, and back", () => {
  expect(withBase("/", demo)).toBe(demo);
  expect(withBase("/t/antigravity%3Aa1?panel=swarm", demo)).toBe("/agy-ui/demo/t/antigravity%3Aa1?panel=swarm");
  for (const path of ["/", "/settings/about", "/t/antigravity%3Aa1"]) expect(withoutBase(withBase(path, demo), demo)).toBe(path);
});
