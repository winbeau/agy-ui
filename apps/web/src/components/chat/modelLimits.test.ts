import { expect, it } from "vitest";
import { limitFor } from "./modelLimits";

const limit = (label: string, usedPercent: number) => ({ label, usedPercent, resetsAt: null });
const grouped = [limit("Gemini Models (7d)", 63), limit("Gemini Models (5h)", 95), limit("Claude and GPT models (5h)", 10)];

it("takes the tightest window of the model's family", () => {
  expect(limitFor(grouped, "Gemini Neon")?.usedPercent).toBe(95);
  expect(limitFor(grouped, "Claude Opus 5.5")?.usedPercent).toBe(10);
  expect(limitFor(grouped, "Orchestrator (Neon)")?.usedPercent).toBe(95);
});

it("applies limits without a family to every model and unknown families to none", () => {
  expect(limitFor([limit("5h", 40), limit("7d", 80)], "Anything")?.usedPercent).toBe(80);
  expect(limitFor(grouped, "Mystery")).toBeUndefined();
});
