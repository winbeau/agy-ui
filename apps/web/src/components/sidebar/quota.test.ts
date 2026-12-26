import { expect, it, vi } from "vitest";
import type { AgentInfo } from "~/api/types";
import { groupInUse, quotaGroups, rateLimitSource, remainingPercent, resetLabel } from "../chat/RateLimits";

vi.mock("~/state/store", () => ({ useStore: vi.fn() }));
vi.mock("~/state/prefs", () => ({ usePrefs: vi.fn() }));
vi.mock("~/i18n", () => ({ useT: vi.fn() }));
vi.mock("../ui/overlay", () => ({ Popover: vi.fn(), PopoverClose: vi.fn(), PopoverPopup: vi.fn(), PopoverTrigger: vi.fn(), Tip: vi.fn() }));

const limit = (label: string, usedPercent: number) => ({ label, usedPercent, resetsAt: null });

it("groups limits by the models that share them, short windows first", () => {
  const groups = quotaGroups([limit("Gemini Models (7d)", 27), limit("Gemini Models (5h)", 66), limit("Claude and GPT models (5h)", 0)]);
  expect(groups.map(({ name, windows }) => [name, windows.map(({ span }) => span)])).toEqual([
    ["Gemini Models", ["5h", "7d"]],
    ["Claude and GPT models", ["5h"]],
  ]);
});

it("picks the group the model draws on, and the first one without a model", () => {
  const groups = quotaGroups([limit("Gemini Models (5h)", 10), limit("Claude and GPT models (5h)", 100), limit("Claude and GPT models (7d)", 80)]);
  expect(groupInUse(groups, "Gemini Neon")?.name).toBe("Gemini Models");
  expect(groupInUse(groups, "Claude Opus")?.name).toBe("Claude and GPT models");
  expect(groupInUse(groups, null)?.name).toBe("Gemini Models");
  expect(groupInUse([], "Gemini Neon")).toBeNull();
});

it("names the two largest units until a reset", () => {
  const t = ((key: string, values?: Record<string, unknown>) => (key === "usage.resetsIn" ? `in ${values!.time}` : `${values!.n}${key.slice(5, 6)}`)) as never;
  const at = (minutes: number) => resetLabel({ ...limit("5h", 0), resetsAt: minutes * 60_000 }, 0, t);
  expect([at(0.2), at(45), at(204), at(120), at(39 * 60 + 5), at(6 * 1440)]).toEqual(["in 1m", "in 45m", "in 3h 24m", "in 2h", "in 1d 15h", "in 6d"]);
});

it("keeps limits without a group name together", () => {
  expect(quotaGroups([limit("Weekly", 61), limit("5h", 84)])).toMatchObject([{ name: null, windows: [{ span: "5h" }, { span: "7d" }] }]);
});

it("takes a window that started over as full again", () => {
  const agent = { rateLimits: [{ ...limit("5h", 96), resetsAt: 1_000 }, { ...limit("7d", 40), resetsAt: 9_000 }], rateLimitsUpdatedAt: 500, auth: { provider: null } } as unknown as AgentInfo;
  const left = (now: number) => rateLimitSource(agent, now).limits.map(remainingPercent);
  expect(left(999)).toEqual([4, 60]);
  expect(left(1_000)).toEqual([100, 60]);
  expect(rateLimitSource(agent, 1_000).limits[0]!.resetsAt).toBeNull();
});

it("shows nothing or everything only when that is so", () => {
  expect([0, 0.08, 50.4, 99.96, 100].map((used) => remainingPercent(limit("5h", used)))).toEqual([100, 99, 50, 1, 0]);
});
