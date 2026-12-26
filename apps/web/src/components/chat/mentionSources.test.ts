import { expect, it, vi } from "vitest";
import type { ThreadSummary } from "~/api/types";

vi.mock("~/state/store", () => ({ useStore: () => null }));
vi.mock("~/state/prefs", () => ({ usePrefs: () => null }));
vi.mock("~/api/client", () => ({ client: () => null }));
const { conversationHits, folderHits } = await import("./mentionSources");

it("offers the folders that lead to the files found, shallow ones first", () => {
  const paths = ["apps/web/src/components/chat/Composer.tsx", "apps/web/src/components/ui/button.tsx", "docs/components.md"];
  expect(folderHits(paths, "comp")).toEqual(["apps/web/src/components"]);
  expect(folderHits(paths, "web/src")).toEqual(["apps/web/src", "apps/web/src/components", "apps/web/src/components/chat", "apps/web/src/components/ui"]);
  expect(folderHits(paths, "none")).toEqual([]);
});

it("offers other root conversations of the primary agent, newest first", () => {
  const thread = (id: string, title: string, updatedAt: number, patch = {}) =>
    ({ id, nativeId: id, agentId: "antigravity", title, updatedAt, parent: null, cwd: "/p/app", ...patch }) as unknown as ThreadSummary;
  const threads = [thread("a", "Fix login", 1), thread("b", "Login flow", 3), thread("c", "Login child", 4, { parent: {} }), thread("d", "Login other", 5, { agentId: "codex" })];
  expect(conversationHits(threads, "login", "x").map((hit) => hit.id)).toEqual(["b", "a"]);
  expect(conversationHits(threads, "login", "b").map((hit) => hit.id)).toEqual(["a"]);
  expect(conversationHits(threads, "", "x")).toEqual([]);
});
