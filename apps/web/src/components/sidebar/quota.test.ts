import { expect, it, vi } from "vitest";
import { quotaGroups, tightestGroup } from "../chat/RateLimits";

vi.mock("~/state/store", () => ({ useStore: vi.fn() }));
vi.mock("~/state/prefs", () => ({ usePrefs: vi.fn() }));
vi.mock("~/i18n", () => ({ useT: vi.fn() }));
vi.mock("../ui/overlay", () => ({ Popover: vi.fn(), PopoverPopup: vi.fn(), PopoverTrigger: vi.fn(), Tip: vi.fn() }));

const limit = (label: string, usedPercent: number) => ({ label, usedPercent, resetsAt: null });

it("groups limits by the models that share them, short windows first", () => {
  const groups = quotaGroups([limit("Gemini Models (7d)", 27), limit("Gemini Models (5h)", 66), limit("Claude and GPT models (5h)", 0)]);
  expect(groups.map(({ name, windows }) => [name, windows.map(({ span }) => span)])).toEqual([
    ["Gemini Models", ["5h", "7d"]],
    ["Claude and GPT models", ["5h"]],
  ]);
});

it("picks the group with the least left, and the first one on a tie", () => {
  const groups = quotaGroups([limit("Gemini Models (5h)", 10), limit("Claude and GPT models (5h)", 0), limit("Claude and GPT models (7d)", 80)]);
  expect(tightestGroup(groups)?.name).toBe("Claude and GPT models");
  expect(tightestGroup(quotaGroups([limit("One (5h)", 0), limit("Two (5h)", 0)]))?.name).toBe("One");
  expect(tightestGroup([])).toBeNull();
});

it("keeps limits without a group name together", () => {
  expect(quotaGroups([limit("Weekly", 61), limit("5h", 84)])).toMatchObject([{ name: null, windows: [{ span: "5h" }, { span: "7d" }] }]);
});
