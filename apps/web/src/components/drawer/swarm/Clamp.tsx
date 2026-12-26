import { type FocusEvent, type MouseEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";

const reports = new Map<Element, (heightRem: number) => void>();
let observer: ResizeObserver | null = null;

/** One observer for every clamped body. Rows skipped by `content-visibility` report nothing until
 * they come near the view, so a long board measures only what is being read. */
function observeHeight(element: Element, report: (heightRem: number) => void) {
  observer ??= new ResizeObserver((entries) => {
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    for (const { target, contentRect } of entries) if (contentRect.height > 0) reports.get(target)?.(contentRect.height / rem);
  });
  reports.set(element, report);
  observer.observe(element);
  return () => {
    reports.delete(element);
    observer?.unobserve(element);
  };
}

/** Content this much taller than its limit is shown whole: hiding a line or two is not worth a click. */
const SLACK = 1.25;

/** Cuts tall content with a fade; a click opens it, another folds it, and the keyboard finds a button. `suspect` is false for content that surely fits,
 * which then costs nothing. `part` is the start of content too long to draw whole while it is folded. */
export function Clamp({ heightRem, suspect, part, onToggle, children }: { heightRem: number; suspect: boolean; part?: ReactNode; onToggle?: () => void; children: ReactNode }) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [tall, setTall] = useState(true);
  const [open, setOpen] = useState(false);
  const foldable = part !== undefined || (suspect && tall);
  const clamped = foldable && !open;

  useLayoutEffect(() => {
    if (!suspect || part !== undefined || !content.current) return;
    return observeHeight(content.current, (height) => setTall(height > heightRem * SLACK));
  }, [suspect, part !== undefined, heightRem]);

  const expand = () => {
    onToggle?.();
    setOpen(true);
  };
  const collapse = () => {
    onToggle?.();
    flushSync(() => setOpen(false));
    (root.current?.closest("[data-seq]") ?? root.current)?.scrollIntoView({ block: "nearest" });
  };
  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    // The second click of a double click selects a word.
    if (event.detail > 1 || (event.target as Element).closest("a, button, input") || getSelection()?.toString()) return;
    if (open) collapse();
    else expand();
  };
  /** The keyboard can reach a link below the fold. */
  const onFocus = (event: FocusEvent<HTMLDivElement>) => {
    if (event.target.getBoundingClientRect().bottom > event.currentTarget.getBoundingClientRect().bottom) expand();
  };

  return (
    <div ref={root} className="min-w-0">
      <div
        onClick={foldable ? onClick : undefined}
        onFocus={clamped ? onFocus : undefined}
        style={clamped ? { maxHeight: `${heightRem}rem` } : undefined}
        className={cn(foldable && "cursor-pointer", clamped && "overflow-clip [mask-image:linear-gradient(to_bottom,black_72%,transparent)]")}
      >
        <div ref={content}>{clamped && part !== undefined ? part : children}</div>
      </div>
      {foldable ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={open ? collapse : expand}
          className={cn("mt-1 rounded-sm text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", !open && "sr-only focus-visible:not-sr-only")}
        >
          {open ? t("item.showLess") : t("item.showFull")}
        </button>
      ) : null}
    </div>
  );
}
