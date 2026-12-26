import { client } from "~/api/client";
import { plainWords } from "~/lib/quote";
import { useStore } from "~/state/store";

const SOURCE = "[data-quote-source]";
const HIGHLIGHT_MS = 1500;
const FADE_MS = 300;
const MAX_QUERY = 200;

/** How a timeline lets a quote move it. */
export interface QuoteReveal {
  /** Stops following the end of the conversation. */
  release: () => void;
  /** Brings a message into the rendered window, loading history as needed. */
  reveal: (target: { itemId: string; ordinal: number }) => Promise<void>;
}

const timelines = new Map<string, QuoteReveal>();

export function registerQuoteReveal(threadId: string, timeline: QuoteReveal) {
  timelines.set(threadId, timeline);
  return () => {
    if (timelines.get(threadId) === timeline) timelines.delete(threadId);
  };
}

/** The block inside `source` where `words` start, comparing text without regard to spacing. */
export function findQuotedBlock(source: HTMLElement, words: string): HTMLElement | null {
  const walker = document.createTreeWalker(source, NodeFilter.SHOW_TEXT);
  const spans: { element: HTMLElement; end: number }[] = [];
  let text = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node.parentElement;
    if (!element || element.closest("svg, .katex-mathml, [aria-hidden='true']")) continue;
    // Spacing between blocks differs from how the selection wrote it, so the match ignores all of it.
    text += (node.nodeValue ?? "").replace(/\s+/g, "");
    spans.push({ element, end: text.length });
  }
  const at = text.indexOf(words.replace(/\s+/g, ""));
  const start = at < 0 ? undefined : spans.find((span) => span.end > at)?.element;
  return start?.closest<HTMLElement>("p, li, pre, blockquote, td, th, h1, h2, h3, h4, h5, h6") ?? start ?? null;
}

function flash(block: HTMLElement) {
  for (let element: HTMLElement | null = block; element; element = element.parentElement) {
    if (element instanceof HTMLDetailsElement) element.open = true;
  }
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  block.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" });
  if (block.dataset.quoteFlash !== undefined) return;
  block.dataset.quoteFlash = "on";
  setTimeout(() => {
    block.dataset.quoteFlash = "off";
    setTimeout(() => delete block.dataset.quoteFlash, FADE_MS);
  }, HIGHLIGHT_MS);
}

/** The nearest rendered place before `origin` that says `words`, else the nearest after it. */
function findRendered(root: ParentNode, words: string, origin: Element | null) {
  const sources = [...root.querySelectorAll<HTMLElement>(SOURCE)].filter((source) => !origin || !source.contains(origin));
  const after = origin ? sources.findIndex((source) => origin.compareDocumentPosition(source) & Node.DOCUMENT_POSITION_FOLLOWING) : -1;
  const split = after < 0 ? sources.length : after;
  for (const source of [...sources.slice(0, split).reverse(), ...sources.slice(split)]) {
    const block = findQuotedBlock(source, words);
    if (block) return block;
  }
  return null;
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** Scrolls to where a quote came from and lights it up. Resolves to false when it is nowhere in the thread. */
export async function jumpToQuote(threadId: string, quote: string, origin: Element | null): Promise<boolean> {
  const words = plainWords(quote);
  if (!words) return false;
  const own = origin?.closest<HTMLElement>("[data-quote-root]") ?? null;
  const root = document.querySelector<HTMLElement>(`[data-quote-root="${CSS.escape(threadId)}"]`);
  const timeline = timelines.get(threadId);
  for (const place of new Set([own, root])) {
    const rendered = place && findRendered(place, words, place === own ? origin : null);
    if (!rendered) continue;
    if (place === root) timeline?.release();
    flash(rendered);
    return true;
  }
  if (!timeline || !root) return false;
  const inside = own === root ? origin : null;
  const longest = quote.split("\n").map((line) => line.trim()).reduce((best, line) => (line.length > best.length ? line : best), "");
  const { matches } = await client().request("threads.find", { threadId, query: longest.slice(0, MAX_QUERY) });
  const asker = inside?.closest<HTMLElement>("[data-item-id]")?.dataset.itemId;
  const limit = useStore.getState().open[threadId]?.items.find((item) => item.id === asker)?.ordinal ?? Number.MAX_SAFE_INTEGER;
  const match = matches.findLast((entry) => entry.ordinal < limit) ?? matches.find((entry) => entry.itemId !== asker);
  if (!match) return false;
  await timeline.reveal(match);
  await nextFrame();
  await nextFrame();
  const row = root.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(match.itemId)}"]`);
  if (!row) return false;
  flash(findQuotedBlock(row, words) ?? row);
  return true;
}
