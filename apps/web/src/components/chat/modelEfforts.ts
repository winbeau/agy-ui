import { useEffect, useState } from "react";
import { client } from "~/api/client";
import { getPrefs } from "~/state/prefs";
import { useStore } from "~/state/store";

type Efforts = Record<string, string[]>;

const NONE: Efforts = {};
const known = new Map<string, { revision: number; efforts: Efforts }>();

/** Effort levels each model of an agent offers. Empty until the agent has listed them. */
export function useModelEfforts(agentId: string | null): Efforts {
  const revision = useStore((s) => (agentId ? (s.optionsRevision[agentId] ?? 0) : 0));
  const [, refresh] = useState(0);
  useEffect(() => {
    if (!agentId || known.get(agentId)?.revision === revision) return;
    let current = true;
    client()
      .request("agents.options", { agentId })
      .then((result) => {
        known.set(agentId, { revision, efforts: result.modelEfforts ?? NONE });
        if (current) refresh((n) => n + 1);
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [agentId, revision]);
  return (agentId && known.get(agentId)?.efforts) || NONE;
}

/** The effort last used with a model, which choosing that model brings back. */
export function rememberedEffort(agentId: string | null, model: string, optionId: string): string | undefined {
  return agentId ? getPrefs().agentOptions?.[agentId]?.byModel?.[model]?.[optionId] : undefined;
}
