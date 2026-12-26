import { useEffect, useState } from "react";
import { client } from "~/api/client";
import type { ConfigOption, ThreadSummary } from "~/api/types";
import type { OpenThread } from "~/state/store";

const NONE: ConfigOption[] = [];

/** A thread reports its options once its session runs. Until then it shows the agent's own choices
 * for that folder, set to the model the thread last used, so the controls are there from the start;
 * changing one resumes the session. */
export function useThreadOptions(thread: OpenThread, summary: ThreadSummary): ConfigOption[] {
  const { agentId, cwd, model, resumable } = summary;
  const missing = thread.options.length === 0 && resumable;
  const [fallback, setFallback] = useState<{ key: string; options: ConfigOption[] } | null>(null);
  const key = `${agentId}\n${cwd ?? ""}`;
  useEffect(() => {
    if (!missing) return;
    let current = true;
    client()
      .request("agents.options", { agentId, ...(cwd ? { cwd } : {}) })
      .then(({ options }) => current && setFallback({ key, options }))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [missing, agentId, cwd, key]);
  if (!missing) return thread.options;
  if (fallback?.key !== key) return NONE;
  return withModel(fallback, model);
}

const applied = new WeakMap<object, Map<string | null, ConfigOption[]>>();

/** The same array for the same inputs, so the composer does not measure itself again. */
function withModel(fallback: { options: ConfigOption[] }, model: string | null) {
  let byModel = applied.get(fallback);
  if (!byModel) applied.set(fallback, (byModel = new Map()));
  let options = byModel.get(model);
  if (!options) {
    options = fallback.options.map((option) =>
      option.category === "model" && model && option.choices.some((choice) => choice.value === model) ? { ...option, currentValue: model } : option,
    );
    byModel.set(model, options);
  }
  return options;
}
