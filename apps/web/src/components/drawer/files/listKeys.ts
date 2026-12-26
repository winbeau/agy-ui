import type { KeyboardEvent } from "react";

/** Where a key moves focus between a search field (`index` null) and the entries below it. */
export function listStep(key: string, index: number | null, count: number): number | "search" | null {
  if (count === 0) return null;
  if (index === null) return key === "ArrowDown" ? 0 : null;
  switch (key) {
    case "ArrowDown":
      return Math.min(index + 1, count - 1);
    case "ArrowUp":
      return index === 0 ? "search" : index - 1;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

/** Keys of a `[data-list-search]` field with `[data-entry]` buttons below it. Focus itself moves:
 * a `listbox` that stays on screen would count as an open overlay and turn the app's shortcuts off. */
export function onListKeyDown(event: KeyboardEvent<HTMLElement>, clear: () => void) {
  if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
  const search = event.currentTarget.querySelector<HTMLInputElement>("[data-list-search]");
  const entries = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-entry]")];
  const index = entries.indexOf(event.target as HTMLElement);
  const searching = event.target === search;
  if (!search || (!searching && index < 0)) return;

  if (event.key === "Escape") {
    if (!search.value) return;
    event.preventDefault();
    event.stopPropagation();
    clear();
    search.focus();
    return;
  }
  if (searching && event.key === "Enter") {
    event.preventDefault();
    if (search.value.trim() && !entries[0]?.hasAttribute("data-stale")) entries[0]?.click();
    return;
  }
  const step = listStep(event.key, searching ? null : index, entries.length);
  if (step !== null) {
    event.preventDefault();
    const target = step === "search" ? search : entries[step];
    target?.focus();
    target?.scrollIntoView({ block: "nearest" });
  } else if (!searching && ((event.key.length === 1 && event.key !== " ") || event.key === "Backspace")) {
    search.focus();
  }
}
