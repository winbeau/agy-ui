import { type RefObject, useDeferredValue, useEffect, useMemo, useState } from "react";
import { type FindOccurrence, collectFindRanges, useFindHighlights } from "../../chat/threadFind";
import type { ReviewFile } from "./FileSection";
import { type DiffRow, countMatches } from "./diffRows";

/** Finds text inside the diffs. `rowsOf` gives the rows of a file, or null until its diff is read. */
export function useReviewSearch(root: RefObject<HTMLElement | null>, files: ReviewFile[], rowsOf: (file: ReviewFile) => DiffRow[] | null) {
  const [typed, setTyped] = useState("");
  const [step, setStep] = useState({ index: 0, moved: 0 });
  const query = useDeferredValue(typed);
  const searching = query.trim() !== "";

  const counts = useMemo(() => {
    const found = new Map<string, number>();
    if (!searching) return found;
    for (const file of files) {
      const rows = rowsOf(file);
      if (rows) found.set(file.key, countMatches(rows, query));
    }
    return found;
  }, [searching, files, rowsOf, query]);

  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  const index = Math.min(step.index, Math.max(0, total - 1));
  const active = useMemo<FindOccurrence | null>(() => {
    let left = index;
    for (const [itemId, count] of counts) {
      if (left < count) return { itemId, ordinal: 0, occurrence: left };
      left -= count;
    }
    return null;
  }, [counts, index]);

  const [element, setElement] = useState<HTMLElement | null>(null);
  useEffect(() => setElement(root.current), [root]);
  useFindHighlights(searching ? element : null, query, active);

  const itemId = active?.itemId;
  const occurrence = active?.occurrence;
  useEffect(() => {
    if (!element || itemId === undefined || occurrence === undefined) return;
    const frame = requestAnimationFrame(() => {
      const section = element.querySelector(`[data-review-file="${CSS.escape(itemId)}"]`);
      const match = section && collectFindRanges(section, query)[occurrence];
      match?.range.startContainer.parentElement?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [element, query, itemId, occurrence, step.moved]);

  return {
    typed,
    searching,
    counts,
    total,
    index,
    pending: searching && counts.size < files.length,
    setQuery: (value: string) => {
      setTyped(value);
      setStep({ index: 0, moved: 0 });
    },
    move: (delta: 1 | -1) => {
      if (total > 0) setStep((current) => ({ index: (index + delta + total) % total, moved: current.moved + 1 }));
    },
  };
}
