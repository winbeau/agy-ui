import { expect, it, vi } from "vitest";
import { isCopy, isSelectAll, leavesTerminal, selectionCommand } from "./keys";

vi.mock("~/lib/utils", () => ({ isMac: false }));
vi.mock("~/lib/desktopChrome", () => ({ getDesktopChrome: () => ({ chrome: "custom" }) }));
vi.mock("~/state/prefs", () => ({ usePrefs: { getState: () => ({ keybindings: {} }) } }));

const press = (code: string, modifiers = "") =>
  ({
    code,
    key: code,
    metaKey: modifiers.includes("meta"),
    ctrlKey: modifiers.includes("ctrl"),
    altKey: modifiers.includes("alt"),
    shiftKey: modifiers.includes("shift"),
  }) as KeyboardEvent;

it("leaves every ⌘ shortcut to the app on a Mac and everything else to the shell", () => {
  expect(leavesTerminal(press("KeyK", "meta"), true)).toBe(true);
  for (const event of [press("Escape"), press("Tab"), press("ArrowUp"), press("ArrowUp", "alt"), press("KeyC", "ctrl"), press("KeyS", "alt")]) {
    expect(leavesTerminal(event, true)).toBe(false);
  }
});

it("keeps plain Ctrl keys in the shell elsewhere, except for the palette", () => {
  expect(leavesTerminal(press("KeyK", "ctrl"), false)).toBe(true);
  expect(leavesTerminal(press("KeyD", "ctrl shift"), false)).toBe(true);
  expect(leavesTerminal(press("KeyB", "ctrl alt"), false)).toBe(true);
  for (const event of [press("KeyB", "ctrl"), press("KeyL", "ctrl"), press("KeyF", "ctrl"), press("ArrowUp", "alt"), press("Escape"), press("KeyX", "ctrl shift")]) {
    expect(leavesTerminal(event, false)).toBe(false);
  }
});

it("knows the copy and select-all keys of each system", () => {
  expect([isCopy(press("KeyC", "meta"), true), isCopy(press("KeyC", "ctrl"), true)]).toEqual([true, false]);
  expect([isCopy(press("KeyC", "ctrl"), false), isCopy(press("KeyC", "ctrl shift"), false), isCopy(press("KeyC", "ctrl alt"), false)]).toEqual([true, true, false]);
  expect([isSelectAll(press("KeyA", "meta"), true), isSelectAll(press("KeyA", "ctrl"), false)]).toEqual([true, false]);
});

it("knows the keys that act on selected output", () => {
  expect([selectionCommand(press("KeyL", "ctrl")), selectionCommand(press("KeyE", "ctrl")), selectionCommand(press("KeyR", "ctrl"))]).toEqual(["quote", "ask", null]);
});
