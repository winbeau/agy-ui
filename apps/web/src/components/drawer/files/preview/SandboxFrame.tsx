import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { sandboxDocument } from "./sandbox";

/** HTML from a file, in a frame that runs no scripts, belongs to no origin and loads nothing from
 * outside. With a `width`, a page laid out for more room than there is scales down to fit. */
export function SandboxFrame({ title, html, css, width }: { title: string; html: string; css?: string; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  const source = useMemo(() => sandboxDocument(html, css), [html, css]);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => setRoom({ width: node.clientWidth, height: node.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const scale = width && room ? Math.min(1, room.width / width) : 1;
  return (
    <div ref={ref} className="relative h-full overflow-hidden bg-white">
      {room && room.width > 0 ? (
        <iframe
          sandbox=""
          title={title}
          srcDoc={source}
          style={{ width: room.width / scale, height: room.height / scale, transform: `scale(${scale})` }}
          className="absolute top-0 left-0 max-w-none origin-top-left border-0 bg-white [color-scheme:light]"
        />
      ) : null}
    </div>
  );
}
