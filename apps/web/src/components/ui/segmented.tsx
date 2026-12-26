import type { LucideIcon } from "lucide-react";
import { useRef } from "react";
import { cn } from "~/lib/utils";

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  disabled,
  className,
  label,
}: {
  value: T;
  options: { value: T; label: string; icon?: LucideIcon }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
  label?: string;
}) {
  const buttonsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (index: number, delta: number) => {
    if (disabled || options.length === 0) return;
    const next = (index + delta + options.length) % options.length;
    onChange(options[next]!.value);
    buttonsRef.current[next]?.focus();
  };

  const hasSelected = options.some((option) => option.value === value);

  return (
    <div className={cn("flex max-w-full overflow-x-auto rounded-full border border-border bg-secondary p-0.5 [scrollbar-width:none]", disabled && "opacity-60", className)} role="radiogroup" aria-label={label}>
      {options.map((option, index) => {
        const selected = value === option.value;
        const focusable = selected || (!hasSelected && index === 0);
        return (
          <button
            key={option.value}
            ref={(el) => {
              buttonsRef.current[index] = el;
            }}
            type="button"
            role="radio"
            disabled={disabled}
            tabIndex={disabled ? -1 : focusable ? 0 : -1}
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                event.preventDefault();
                move(index, 1);
              } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                event.preventDefault();
                move(index, -1);
              } else if (event.key === "Home") {
                event.preventDefault();
                move(0, 0);
              } else if (event.key === "End") {
                event.preventDefault();
                move(options.length - 1, 0);
              }
            }}
            className={cn(
              "flex h-6.5 items-center justify-center gap-1.5 rounded-full px-2.5 text-sm whitespace-nowrap text-secondary-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none",
              selected && "bg-background text-foreground shadow-raised dark:bg-input dark:shadow-none",
            )}
          >
            {option.icon ? <option.icon className="size-3.5" /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
