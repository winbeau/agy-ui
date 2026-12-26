import { COMMANDS, matchesCommand } from "~/lib/keyboard";
import { isMac } from "~/lib/utils";

type KeyPress = Pick<KeyboardEvent, "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">;

/** Whether a key press belongs to the app although the terminal has the focus. ⌘ means nothing to a
 * shell. Ctrl does, so elsewhere only the palette and shortcuts with a second modifier leave it. */
export function leavesTerminal(event: KeyboardEvent, mac = isMac) {
  if (mac) return event.metaKey;
  const command = COMMANDS.find(({ id }) => matchesCommand(event, id));
  return !!command && event.ctrlKey && (command.id === "palette" || event.shiftKey || event.altKey);
}

/** ⌘C, or Ctrl+C with or without Shift; the terminal copies only when something is selected. */
export function isCopy(event: KeyPress, mac = isMac) {
  return event.code === "KeyC" && !event.altKey && (mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey);
}

export type SelectionCommand = "quote" | "ask";

/** What a key press asks for the selected output, if anything. */
export function selectionCommand(event: KeyboardEvent): SelectionCommand | null {
  if (matchesCommand(event, "quoteSelection")) return "quote";
  return matchesCommand(event, "askSelection") ? "ask" : null;
}

export function isSelectAll(event: KeyPress, mac = isMac) {
  return mac && event.code === "KeyA" && event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
}
