// Row layout adapted from T3 Code's components/chat/WorkLog.tsx (MIT).
import { ChevronRightIcon } from "lucide-react";
import { type ComponentProps, type ReactNode, useId } from "react";
import { cn } from "~/lib/utils";

/**
 * One quiet line of work: label, status, chevron, then what is fainter still. A `nested` row belongs
 * to an opened one and fills its whole width under the pointer. With `wrap` the label takes the
 * lines it needs instead of being cut off.
 */
export function WorkLogRow({
  label,
  status,
  detail,
  expanded,
  onToggle,
  nested,
  wrap,
  children,
}: {
  label: ReactNode;
  status?: ReactNode;
  detail?: ReactNode;
  expanded?: boolean;
  onToggle?: () => void;
  nested?: boolean;
  wrap?: boolean;
  children?: ReactNode;
}) {
  const detailsId = useId();
  const interactive = onToggle !== undefined;
  return (
    <div className="w-full min-w-0 text-left">
      <div
        role={interactive ? "button" : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-expanded={interactive ? expanded : undefined}
        aria-controls={interactive ? detailsId : undefined}
        onClick={onToggle}
        onKeyDown={(event) => {
          if (interactive && event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            onToggle();
          }
        }}
        className={cn(
          "flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground transition-colors duration-150",
          nested ? "min-h-8 rounded-lg px-2 hover:bg-muted" : "min-h-7 rounded-md px-0.5",
          interactive && "cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
          interactive && !nested && "hover:text-foreground",
        )}
      >
        <div className={cn(wrap ? "min-w-0 py-1 wrap-anywhere" : "truncate [&_*]:whitespace-nowrap", detail ? "shrink-0" : "min-w-0")}>{label}</div>
        {status}
        {interactive ? (
          <ChevronRightIcon
            aria-hidden
            className={cn("size-3.5 shrink-0 opacity-80 transition-transform duration-150 motion-reduce:transition-none", expanded && "rotate-90")}
          />
        ) : null}
        {detail ? <div className="min-w-0 truncate text-muted-foreground/70 [&_*]:whitespace-nowrap">{detail}</div> : null}
      </div>
      {children ? <div id={detailsId}>{children}</div> : null}
    </div>
  );
}

export function WorkLogDetails({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cn("mt-0.5 mb-1.5 flex min-w-0 cursor-auto flex-col gap-2 select-text", className)} />;
}
