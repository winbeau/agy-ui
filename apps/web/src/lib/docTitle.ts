const KEEP = /^(?:[A-Z0-9]{2,}|\d.*)$/;

/** The title Antigravity gives a document: its file name as words, "battle_plan.md" → "Battle Plan". */
export function docTitle(path: string) {
  const name = path.split(/[\\/]/).at(-1) ?? path;
  const stem = name.replace(/\.[A-Za-z0-9]{1,8}$/, "") || name;
  return stem
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((word) => (KEEP.test(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(" ");
}
