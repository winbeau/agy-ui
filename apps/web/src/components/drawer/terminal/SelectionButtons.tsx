import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import { useStore } from "~/state/store";
import { SelectionPill } from "../../chat/SelectionActions";
import { runOnOutput, selectionTarget } from "./sessions";
import { pillSpot, type SelectionBox } from "./text";

/** What can be done with selected output, next to where the selection ends. `screenRef` is the
 * screen's place in the panel, which is the element around both. */
export function SelectionButtons({ id, selection, screenRef }: { id: string; selection: SelectionBox; screenRef: RefObject<HTMLDivElement | null> }) {
  const canQuote = useStore((s) => !!selectionTarget(s)?.quote);
  const canAsk = useStore((s) => !!selectionTarget(s)?.ask);
  const ref = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const pill = ref.current;
    const screen = screenRef.current;
    const panel = screen?.offsetParent;
    if (!pill || !screen || !panel) return;
    const { offsetLeft, offsetTop } = screen;
    const box = { x: selection.x + offsetLeft, top: selection.top + offsetTop, bottom: selection.bottom + offsetTop };
    setSpot(pillSpot(box, { width: pill.offsetWidth, height: pill.offsetHeight }, { width: panel.clientWidth, height: panel.clientHeight }));
  }, [selection, screenRef, canQuote, canAsk]);
  if (!canQuote && !canAsk) return null;
  return (
    <div
      ref={ref}
      className="absolute z-10"
      style={spot ?? { left: 0, top: 0, visibility: "hidden" }}
      // The terminal keeps the focus, and with it the selection.
      onMouseDown={(event) => event.preventDefault()}
    >
      <SelectionPill onQuote={canQuote ? () => runOnOutput(id, "quote") : undefined} onAsk={canAsk ? () => runOnOutput(id, "ask") : undefined} />
    </div>
  );
}
