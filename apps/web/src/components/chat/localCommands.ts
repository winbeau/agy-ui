import type { SlashCommand } from "~/api/types";

/** A command AgyUI carries out itself. The agent's own command of the same name always wins. */
export interface LocalCommand {
  name: string;
  description: string;
  /** Whether text may follow, or the only words that may. Any other text goes to the agent as typed. */
  takesText: boolean | readonly string[];
  run: (text: string) => void;
}

const LOCAL = /^\/([a-z]+)(?=\s|$)\s*([\s\S]*)$/;

export function offeredCommands(agent: readonly SlashCommand[], local: readonly LocalCommand[]): SlashCommand[] {
  const own = local.filter((command) => !agent.some((entry) => entry.name.toLowerCase() === command.name));
  return [...agent, ...own.map(({ name, description }) => ({ name, description, inputHint: null }))];
}

/** The local command a message calls, with its text, or null when the message belongs to the agent. */
export function localCommandOf(draft: string, agent: readonly SlashCommand[], local: readonly LocalCommand[]) {
  const [, name, text] = LOCAL.exec(draft.trim()) ?? [];
  if (!name || agent.some((entry) => entry.name.toLowerCase() === name)) return null;
  const command = local.find((entry) => entry.name === name);
  if (!command) return null;
  const { takesText } = command;
  const fits = !text || takesText === true || (Array.isArray(takesText) && takesText.includes(text.toLowerCase()));
  return fits ? { command, text: text ?? "" } : null;
}
