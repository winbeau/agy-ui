import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { type Quote, quoteRanges } from "~/lib/quote";
import { cn } from "~/lib/utils";

type Piece = { text: string; start: number; kind?: "quote" | "mention"; title?: string };

/** The stretches of a draft that stand for something: quotes, and the files and folders it names. */
export function draftPieces(text: string, quotes: readonly Quote[], mentioned: readonly string[]): Piece[] | null {
  const marks: { start: number; end: number; kind: "quote" | "mention"; title: string }[] = quoteRanges(text, quotes).map(
    ({ start, end, quote }) => ({ start, end, kind: "quote", title: quote.text }),
  );
  for (const path of [...mentioned].sort((a, b) => b.length - a.length)) {
    const name = `@${path}`;
    for (let start = text.indexOf(name); start >= 0; start = text.indexOf(name, start + name.length)) {
      const end = start + name.length;
      const free = marks.every((mark) => mark.end <= start || mark.start >= end);
      if (free && !/[\w/.-]/.test(text[end] ?? "")) marks.push({ start, end, kind: "mention", title: path });
    }
  }
  if (marks.length === 0) return null;
  marks.sort((a, b) => a.start - b.start);
  const pieces: Piece[] = [];
  let last = 0;
  for (const { start, end, kind, title } of marks) {
    if (start > last) pieces.push({ text: text.slice(last, start), start: last });
    pieces.push({ text: text.slice(start, end), start, kind, title });
    last = end;
  }
  if (last < text.length) pieces.push({ text: text.slice(last), start: last });
  return pieces;
}

/** Both layers must break lines at the same places. */
const TEXT_CLASS = "px-3 pt-3 pb-1 text-base leading-5 whitespace-pre-wrap wrap-anywhere sm:text-sm";

/** Makes the text area as high as its text. The box keeps its height meanwhile, so nothing around it moves. */
function fitHeight(area: HTMLTextAreaElement, box: HTMLElement) {
  if (box.clientWidth === 0) return;
  box.style.minHeight = `${box.offsetHeight}px`;
  area.style.height = "0px";
  area.style.height = `${area.scrollHeight}px`;
  box.style.minHeight = "";
}

/** The message box. It stays a plain text area; when the draft holds quotes or mentions, a copy of
 * the text behind the caret draws them as pills. */
export function ComposerInput({
  areaRef,
  quotes,
  mentioned,
  className,
  onScroll,
  ...props
}: React.ComponentProps<"textarea"> & { value: string; areaRef: RefObject<HTMLTextAreaElement | null>; quotes: readonly Quote[]; mentioned: readonly string[] }) {
  const pieces = useMemo(() => draftPieces(props.value, quotes, mentioned), [props.value, quotes, mentioned]);
  const layerRef = useRef<HTMLDivElement>(null);
  const align = () => {
    const area = areaRef.current;
    const layer = layerRef.current;
    if (!area || !layer) return;
    layer.style.width = `${area.clientWidth}px`;
    layer.style.transform = `translateY(${-area.scrollTop}px)`;
  };
  useLayoutEffect(align);
  const boxRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (areaRef.current && boxRef.current) fitHeight(areaRef.current, boxRef.current);
  }, [areaRef, props.value, props.placeholder]);
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    let width = box.clientWidth;
    const observer = new ResizeObserver(() => {
      if (box.clientWidth === width || !areaRef.current) return;
      width = box.clientWidth;
      fitHeight(areaRef.current, box);
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, [areaRef]);
  return (
    <div ref={boxRef} className="relative overflow-hidden">
      <textarea
        ref={areaRef}
        rows={1}
        onScroll={(event) => {
          align();
          onScroll?.(event);
        }}
        className={cn(
          "block max-h-[calc(var(--verre-viewport-height,100dvh)*0.4)] min-h-11 w-full resize-none overflow-x-hidden bg-transparent text-foreground outline-none placeholder:text-placeholder disabled:cursor-not-allowed",
          TEXT_CLASS,
          pieces && "text-transparent caret-foreground",
          className,
        )}
        {...props}
      />
      {pieces ? (
        <div ref={layerRef} aria-hidden className={cn("pointer-events-none absolute top-0 left-0 text-foreground", TEXT_CLASS)}>
          {pieces.map((piece) =>
            piece.kind ? (
              <span
                key={piece.start}
                title={piece.title}
                onMouseDown={(event) => {
                  event.preventDefault();
                  areaRef.current?.focus();
                  areaRef.current?.setSelectionRange(piece.start, piece.start + piece.text.length);
                }}
                className="pointer-events-auto cursor-default rounded-sm bg-primary/10 box-decoration-clone text-link shadow-[0_0_0_2px_color-mix(in_srgb,var(--primary)_10%,transparent)]"
              >
                {piece.text}
              </span>
            ) : (
              piece.text
            ),
          )}
          {/* A line break at the very end has no height of its own. */}
          {"\u200b"}
        </div>
      ) : null}
    </div>
  );
}
