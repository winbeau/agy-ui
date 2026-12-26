import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "~/i18n";
import { formatShortcut, useBinding } from "~/lib/keyboard";
import { actions, canAskSide, useStore } from "~/state/store";
import { focusComposer, insertComposerQuote } from "./Composer";

const GAP = 6;
const EDGE = 8;
/** Touch handles and keyboard selection change the selection in small steps; wait for them to settle. */
const SETTLE_MS = 250;

type Box = { top: number; bottom: number; left: number; right: number };

interface Shown {
  first: Box;
  last: Box;
  bounds: Box;
}

function box(rect: DOMRect | Box): Box {
  return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
}

const SOURCE = "[data-quote-source]";

/** Text of a range as the page shows it, with line breaks between blocks. */
function shownText(range: Range): string {
  const copy = document.createElement("div");
  copy.style.cssText = "position:fixed;left:-9999px;top:0;width:800px;white-space:pre-wrap";
  copy.append(range.cloneContents());
  document.body.append(copy);
  const text = copy.innerText;
  copy.remove();
  return text;
}

/** The part of the current selection that lies on quotable text in `scroller`. */
function quotableRange(scroller: HTMLElement): { range: Range; text: string } | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
  const range = selection.getRangeAt(0);
  if (!scroller.contains(range.startContainer) && !scroller.contains(range.endContainer)) return null;
  const all = scroller.matches(SOURCE) ? [scroller] : [...scroller.querySelectorAll<HTMLElement>(SOURCE)];
  const sources = all.filter((source) => range.intersectsNode(source));
  if (sources.length === 0) return null;
  if (sources[0]!.contains(range.commonAncestorContainer)) {
    const text = selection.toString();
    return text.trim() ? { range, text } : null;
  }
  const texts = sources.flatMap((source) => {
    const part = document.createRange();
    part.selectNodeContents(source);
    if (part.compareBoundaryPoints(Range.START_TO_START, range) < 0) part.setStart(range.startContainer, range.startOffset);
    if (part.compareBoundaryPoints(Range.END_TO_END, range) > 0) part.setEnd(range.endContainer, range.endOffset);
    const text = shownText(part).trim();
    return text ? [text] : [];
  });
  return texts.length ? { range, text: texts.join("\n\n") } : null;
}

type Command = "quote" | "ask";

/** The places on screen that offer their selected text, by thread. */
const quoters = new Map<string, Set<{ holds: () => boolean; run: (command: Command) => void }>>();

const quoterOf = (threadId: string) => [...(quoters.get(threadId) ?? [])].find((quoter) => quoter.holds());

export function hasQuotableSelection(threadId: string): boolean {
  return !!quoterOf(threadId);
}

/** Quotes the selected text into the composer, or starts a side question about it. */
export function runOnSelection(threadId: string, command: Command) {
  quoterOf(threadId)?.run(command);
}

/** The buttons for selected text: named, with their shortcuts, and without icons. */
export function SelectionPill({ onQuote, onAsk }: { onQuote?: () => void; onAsk?: () => void }) {
  const t = useT();
  const quoteKeys = formatShortcut(useBinding("quoteSelection"));
  const askKeys = formatShortcut(useBinding("askSelection"));
  const button = (label: string, keys: string, run: () => void): ReactNode => (
    <button
      type="button"
      onClick={run}
      className="flex h-7 items-center gap-1.5 px-2.5 text-sm whitespace-nowrap outline-none hover:bg-secondary focus-visible:bg-secondary not-first:border-s not-first:border-border"
    >
      {label}
      {keys ? <span className="opacity-50">{keys}</span> : null}
    </button>
  );
  return (
    <div className="surface-popover flex overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-raised">
      {onQuote ? button(t("selection.quote"), quoteKeys, onQuote) : null}
      {onAsk ? button(t("side.title"), askKeys, onAsk) : null}
    </div>
  );
}

/** Floating actions for selected conversation or document text: quote it into the composer, or ask a
 * side question about it where the agent has side questions. */
export function SelectionActions({ threadId, scrollerRef }: { threadId: string; scrollerRef: RefObject<HTMLDivElement | null> }) {
  const canQuote = useStore((s) => !!(s.threads[threadId] ?? s.open[threadId]?.summary)?.resumable);
  const canAsk = useStore((s) => canAskSide(s, threadId));
  const enabled = canQuote || canAsk;
  const [shown, setShown] = useState<Shown | null>(null);
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  /** The bar is on screen: shown, and with room to place it. */
  const visibleRef = useRef(false);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!enabled || !scroller) return;
    let pointerDown = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let readFrame = 0;
    let placeFrame = 0;
    let range: Range | null = null;

    const cancel = () => {
      clearTimeout(timer);
      cancelAnimationFrame(readFrame);
      cancelAnimationFrame(placeFrame);
    };
    const hide = () => {
      range = null;
      setShown(null);
    };
    const place = () => {
      if (!range) return;
      const bounds = scroller.getBoundingClientRect();
      const lines = [...range.getClientRects()].filter(
        (rect) => (rect.width > 0 || rect.height > 0) && rect.bottom > bounds.top && rect.top < bounds.bottom,
      );
      const first = lines[0];
      const last = lines.at(-1);
      setShown(first && last ? { first: box(first), last: box(last), bounds: box(bounds) } : null);
    };
    const read = () => {
      const quotable = quotableRange(scroller);
      if (!quotable) return hide();
      range = quotable.range;
      place();
    };
    const schedule = (delay: number) => {
      cancel();
      timer = setTimeout(() => {
        readFrame = requestAnimationFrame(read);
      }, delay);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (barRef.current?.contains(event.target as Node)) return;
      if (event.isPrimary && event.button === 0) pointerDown = true;
      cancel();
      hide();
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!event.isPrimary || !pointerDown) return;
      pointerDown = false;
      schedule(0);
    };
    const onPointerCancel = () => {
      if (!pointerDown) return;
      pointerDown = false;
      schedule(SETTLE_MS);
    };
    const onSelectionChange = () => {
      if (barRef.current?.contains(document.activeElement)) return;
      if (pointerDown) return;
      schedule(SETTLE_MS);
    };
    const onMove = () => {
      if (!range) return;
      cancelAnimationFrame(placeFrame);
      placeFrame = requestAnimationFrame(place);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape" && visibleRef.current) {
        const active = document.activeElement;
        if (active && active !== document.body && !scroller.contains(active) && !barRef.current?.contains(active)) return;
        event.preventDefault();
        cancel();
        hide();
        return;
      }
      if (
        event.key === "Tab" &&
        !event.shiftKey &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        visibleRef.current &&
        barRef.current &&
        !barRef.current.contains(event.target as Node)
      ) {
        const active = document.activeElement;
        if (active && active !== document.body && active.closest("input, textarea, select, [contenteditable='true']")) return;
        const firstButton = barRef.current.querySelector<HTMLButtonElement>("button:not(:disabled)");
        if (!firstButton) return;
        event.preventDefault();
        event.stopPropagation();
        firstButton.focus({ preventScroll: true });
      }
    };
    // The timeline also shrinks without scrolling, e.g. when an approval card opens below it.
    const resized = new ResizeObserver(onMove);
    resized.observe(scroller);
    if (scroller.firstElementChild) resized.observe(scroller.firstElementChild);

    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("pointercancel", onPointerCancel, true);
    document.addEventListener("selectionchange", onSelectionChange);
    scroller.addEventListener("scroll", onMove, { capture: true, passive: true });
    window.addEventListener("resize", onMove);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      cancel();
      resized.disconnect();
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointerup", onPointerUp, true);
      window.removeEventListener("pointercancel", onPointerCancel, true);
      document.removeEventListener("selectionchange", onSelectionChange);
      scroller.removeEventListener("scroll", onMove, { capture: true });
      window.removeEventListener("resize", onMove);
      document.removeEventListener("keydown", onKeyDown, true);
      setShown(null);
    };
  }, [enabled, scrollerRef]);

  /** Reads the selection as it is now, since it can change after the bar appeared. A selection that
   * no longer fits is left alone for the user, and the bar just closes. */
  const run = (command: Command) => {
    const quotable = scrollerRef.current ? quotableRange(scrollerRef.current) : null;
    if (quotable) window.getSelection()?.removeAllRanges();
    setShown(null);
    if (!quotable || (command === "ask" ? !canAsk : !canQuote)) return;
    if (command === "ask") focusComposer(actions.quoteAside(threadId, quotable.text));
    else insertComposerQuote(threadId, quotable.text);
  };
  const runRef = useRef(run);
  runRef.current = run;

  useEffect(() => {
    if (!enabled) return;
    const quoter = {
      holds: () => !!scrollerRef.current && !!quotableRange(scrollerRef.current),
      run: (command: Command) => runRef.current(command),
    };
    const own = quoters.get(threadId) ?? new Set();
    quoters.set(threadId, own.add(quoter));
    return () => {
      own.delete(quoter);
      if (own.size === 0) quoters.delete(threadId);
    };
  }, [enabled, scrollerRef, threadId]);

  useLayoutEffect(() => {
    const bar = barRef.current;
    const showAt = (next: { x: number; y: number } | null) => {
      visibleRef.current = next !== null;
      setSpot(next);
    };
    if (!shown || !bar) {
      showAt(null);
      return;
    }
    const { width, height } = bar.getBoundingClientRect();
    const { first, last, bounds } = shown;
    const top = Math.max(bounds.top, 0) + EDGE;
    const floor = Math.min(bounds.bottom, window.innerHeight) - EDGE;
    if (floor - top < height) {
      showAt(null);
      return;
    }
    const below = last.bottom + GAP + height <= floor;
    const x = below ? last.right - width / 2 : first.left;
    const y = below ? last.bottom + GAP : first.top - GAP - height;
    const minX = Math.max(bounds.left, 0) + EDGE;
    const maxX = Math.min(bounds.right, window.innerWidth) - width - EDGE;
    showAt({
      x: Math.max(minX, Math.min(x, maxX)),
      y: Math.max(top, Math.min(y, floor - height)),
    });
  }, [shown]);

  if (!shown) return null;

  return createPortal(
    <div
      ref={barRef}
      data-selection-actions
      className="fixed z-40"
      style={spot ? { left: spot.x, top: spot.y } : { left: 0, top: 0, visibility: "hidden" }}
      onPointerDown={(event) => event.preventDefault()}
      onMouseDown={(event) => event.preventDefault()}
    >
      <SelectionPill onQuote={canQuote ? () => run("quote") : undefined} onAsk={canAsk ? () => run("ask") : undefined} />
    </div>,
    document.body,
  );
}
