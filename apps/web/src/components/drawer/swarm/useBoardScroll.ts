import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { firstBelow } from "./boardRules";
import { type ReadingPlace, viewOf } from "./viewMemory";

const NEAR_BOTTOM_PX = 40;

function rowAtTop(view: HTMLElement, rows: HTMLElement): ReadingPlace["anchor"] | null {
  const top = view.getBoundingClientRect().top;
  const { children } = rows;
  for (let index = firstBelow(children.length, (at) => children[at]!.getBoundingClientRect().bottom, top); index < children.length; index += 1) {
    const row = children[index] as HTMLElement;
    if (row.dataset.seq) return { seq: Number(row.dataset.seq), offset: row.getBoundingClientRect().top - top };
  }
  return null;
}

/** Holds the board still under the reader. Rows get their real height only when they come near the
 * view and earlier messages arrive above it, and WebKit has no scroll anchoring of its own, so
 * every change of height is answered here: with the newest message if the reader is at the bottom
 * and follows, otherwise with the row they were looking at. */
export function useBoardScroll(sessionId: string, { lastSeq, follow, start }: { lastSeq: number; follow: boolean; start: ReadingPlace | null }) {
  const view = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const place = useRef({ atBottom: !start, seen: start?.seen ?? lastSeq, anchor: start?.anchor ?? null });
  const latest = useRef({ lastSeq, follow });
  /** The reader touched the scroller since it was last at the bottom. Rows finding their height also scroll it. */
  const moved = useRef(false);
  /** The newest message the reader had when they left the bottom; null while they are there. */
  const [seen, setSeen] = useState<number | null>(start?.seen ?? null);
  const [far, setFar] = useState(false);

  useLayoutEffect(() => {
    latest.current = { lastSeq, follow };
  });

  const read = useCallback(() => {
    const element = view.current;
    if (!element || !rows.current) return;
    const distance = element.scrollHeight - element.clientHeight - element.scrollTop;
    const atBottom = distance < NEAR_BOTTOM_PX || (place.current.atBottom && !moved.current);
    if (distance < NEAR_BOTTOM_PX) moved.current = false;
    const next = {
      atBottom,
      seen: atBottom ? latest.current.lastSeq : place.current.seen,
      anchor: rowAtTop(element, rows.current),
    };
    place.current = next;
    setSeen(atBottom ? null : next.seen);
    setFar(distance > element.clientHeight);
    viewOf(sessionId).place = atBottom || !next.anchor ? null : { anchor: next.anchor, seen: next.seen };
  }, [sessionId]);

  const settle = useCallback(() => {
    const element = view.current;
    if (!element) return;
    const { atBottom, seen: had, anchor } = place.current;
    const holds = !atBottom || (!latest.current.follow && had !== latest.current.lastSeq);
    const row = holds && anchor ? rows.current?.querySelector(`[data-seq="${anchor.seq}"]`) : null;
    if (row && anchor) {
      const shift = row.getBoundingClientRect().top - element.getBoundingClientRect().top - anchor.offset;
      if (Math.abs(shift) > 0.5) element.scrollTop += shift;
    } else {
      element.scrollTop = element.scrollHeight;
    }
    read();
  }, [read]);

  useLayoutEffect(() => {
    settle();
    const observer = new ResizeObserver(settle);
    if (view.current) observer.observe(view.current);
    if (page.current) observer.observe(page.current);
    const element = view.current;
    const touched = () => {
      moved.current = true;
    };
    const inputs = ["wheel", "touchmove", "pointerdown", "keydown"] as const;
    for (const input of inputs) element?.addEventListener(input, touched, { passive: true });
    return () => {
      observer.disconnect();
      for (const input of inputs) element?.removeEventListener(input, touched);
    };
  }, [settle]);

  /** Folding or unfolding a message is not a reason to jump to the newest one. */
  const release = useCallback(() => {
    place.current = { ...place.current, atBottom: false };
  }, []);

  const toLatest = useCallback(() => {
    place.current = { ...place.current, atBottom: true, seen: latest.current.lastSeq };
    moved.current = false;
    if (view.current) view.current.scrollTop = view.current.scrollHeight;
    read();
  }, [read]);

  /** Brings a message near the top, where it stays while the rows around it find their height. */
  const goTo = useCallback(
    (seq: number) => {
      place.current = { ...place.current, atBottom: false, anchor: { seq, offset: 24 } };
      settle();
    },
    [settle],
  );

  return { view, page, rows, onScroll: read, release, toLatest, goTo, seen, far };
}
