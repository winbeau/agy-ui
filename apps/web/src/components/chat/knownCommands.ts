import { useEffect } from "react";
import type { SlashCommand } from "~/api/types";

const KEY = "agy-ui.commands";
const MAX_COMMANDS = 200;

/** The commands each agent last reported. An agent names them only once a session runs, so without
 * this a new conversation could not offer any. */
let known: Record<string, SlashCommand[]> | null = null;

function read(): Record<string, SlashCommand[]> {
  if (known) return known;
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    known = stored && typeof stored === "object" ? (stored as Record<string, SlashCommand[]>) : {};
  } catch {
    known = {};
  }
  return known;
}

/** What to offer in a composer: the session's own commands, else those the agent had last time. */
export function useKnownCommands(agentId: string | undefined, reported: SlashCommand[]): SlashCommand[] {
  useEffect(() => {
    if (!agentId || reported.length === 0) return;
    const commands = reported.slice(0, MAX_COMMANDS);
    if (JSON.stringify(read()[agentId]) === JSON.stringify(commands)) return;
    known = { ...read(), [agentId]: commands };
    try {
      localStorage.setItem(KEY, JSON.stringify(known));
    } catch {
      // Without storage they are known for as long as the page is open.
    }
  }, [agentId, reported]);
  if (reported.length > 0 || !agentId) return reported;
  const remembered = read()[agentId];
  return Array.isArray(remembered) ? remembered : reported;
}
