import { SearchIcon, XIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";
import { Button } from "../../ui/button";
import { Input, Spinner } from "../../ui/primitives";

/** The search field of a panel. `onListKeyDown` on an element around it and its entries moves between them. */
export function SearchField({
  value,
  onChange,
  label,
  pending,
  focusOnMount,
  focusKey = 0,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  pending: boolean;
  focusOnMount?: boolean;
  /** Every new value brings the focus here. */
  focusKey?: number;
  className?: string;
}) {
  const t = useT();
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (focusOnMount && matchMedia("(pointer: fine)").matches) ref.current?.focus({ preventScroll: true });
  }, [focusOnMount]);
  useEffect(() => {
    if (focusKey > 0) ref.current?.focus({ preventScroll: true });
  }, [focusKey]);
  return (
    <div className="relative">
      <SearchIcon className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={ref}
        data-list-search
        value={value}
        placeholder={label}
        aria-label={label}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        className={cn("rounded-lg ps-8.5 pe-8 shadow-none", className)}
      />
      {pending ? (
        <Spinner className="absolute end-2.5 top-1/2 -mt-1.75 size-3.5 text-muted-foreground" />
      ) : value ? (
        <Button
          size="icon-xs"
          variant="ghost-muted"
          tabIndex={-1}
          aria-label={t("side.clear")}
          className="absolute end-1 top-1/2 -translate-y-1/2"
          onClick={() => {
            onChange("");
            ref.current?.focus();
          }}
        >
          <XIcon />
        </Button>
      ) : null}
    </div>
  );
}
