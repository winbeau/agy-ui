import { useCallback, useLayoutEffect, useRef, useState } from "react";

const OVERSCAN = 16;
const STEP = 8;

/** Rows to render around the viewport, in steps so that most scroll events change nothing. */
export function rowRange(top: number, height: number, rowHeight: number) {
  return {
    start: Math.max(0, Math.floor((top / rowHeight - OVERSCAN) / STEP) * STEP),
    end: Math.ceil(((top + height) / rowHeight + OVERSCAN) / STEP) * STEP,
  };
}

/** Renders a long list of equally high rows only near the viewport. */
export function useRowWindow(count: number, rowHeight: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ start: 0, end: 48 });

  const measure = useCallback(() => {
    const node = ref.current;
    if (!node) return;
    const next = rowRange(node.scrollTop, node.clientHeight, rowHeight);
    setRange((current) => (current.start === next.start && current.end === next.end ? current : next));
  }, [rowHeight]);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [measure]);

  const scrollTo = useCallback(
    (index: number) => {
      const node = ref.current;
      if (!node) return;
      const top = index * rowHeight;
      if (top < node.scrollTop) node.scrollTop = top;
      else if (top + rowHeight > node.scrollTop + node.clientHeight) node.scrollTop = top + rowHeight - node.clientHeight;
      measure();
    },
    [measure, rowHeight],
  );

  return { ref, measure, scrollTo, start: Math.min(range.start, count), end: Math.min(range.end, count) };
}
