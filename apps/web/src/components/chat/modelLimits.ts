import type { RateLimit } from "~/api/types";

/** The tightest limit that covers a model. Agents group limits by model family ("Gemini Models (5h)",
 * "Claude and GPT models (7d)"); limits that name no family cover every model. */
export function limitFor(limits: readonly RateLimit[], model: string): RateLimit | undefined {
  const family = /gemini|claude|gpt/i.exec(model)?.[0].toLowerCase() ?? (/orchestrator/i.test(model) ? "gemini" : null);
  const named = limits.filter((limit) => /gemini|claude|gpt/i.test(limit.label));
  const covering = named.length === 0 ? limits : family ? named.filter((limit) => limit.label.toLowerCase().includes(family)) : [];
  return covering.reduce<RateLimit | undefined>((worst, limit) => (!worst || limit.usedPercent > worst.usedPercent ? limit : worst), undefined);
}
