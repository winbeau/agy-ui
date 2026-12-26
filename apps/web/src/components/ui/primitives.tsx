// Badge, Kbd, Spinner, Switch, Input and Textarea adapted from T3 Code's components/ui (MIT).
import { Switch as SwitchPrimitive } from "@base-ui/react/switch";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircleIcon } from "lucide-react";
import type * as React from "react";
import { cn } from "~/lib/utils";

const badgeVariants = cva(
  "relative inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-sm border border-transparent font-medium [&_svg:not([class*='size-'])]:size-3 [&_svg]:shrink-0",
  {
    defaultVariants: { size: "default", variant: "secondary" },
    variants: {
      size: {
        default: "h-5 min-w-5 px-1.5 text-xs sm:h-4.5 sm:text-2xs",
        sm: "h-4 min-w-4 rounded-[.25rem] px-1 text-3xs leading-none",
      },
      variant: {
        default: "bg-primary text-primary-foreground",
        error: "bg-destructive/8 text-destructive-foreground dark:bg-destructive/16",
        info: "bg-info/8 text-info-foreground dark:bg-info/16",
        outline: "border-border bg-transparent text-muted-foreground",
        secondary: "bg-foreground/[0.06] text-secondary-foreground dark:bg-foreground/[0.08]",
        success: "bg-success/8 text-success-foreground dark:bg-success/16",
        warning: "bg-warning/8 text-warning-foreground dark:bg-warning/16",
      },
    },
  },
);

export function Badge({
  className,
  variant,
  size,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant, size }), className)} data-slot="badge" {...props} />;
}

export function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      className={cn(
        "pointer-events-none inline-flex h-5 min-w-5 select-none items-center justify-center gap-1 rounded bg-foreground/[0.07] px-1 font-medium font-sans text-muted-foreground text-xs",
        className,
      )}
      {...props}
    />
  );
}

export function Spinner({ className, ...props }: React.ComponentProps<typeof LoaderCircleIcon>) {
  return <LoaderCircleIcon role="status" className={cn("size-4 animate-spin", className)} {...props} />;
}

const RING_TONES = { error: "stroke-error", warning: "stroke-warning", success: "stroke-success", neutral: "stroke-muted-foreground" } as const;
const RING_RADIUS = 6;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/** A share of something as a small ring that fills clockwise. */
export function Ring({ percent, tone, className }: { percent: number; tone: keyof typeof RING_TONES; className?: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" strokeWidth="2.25" aria-hidden className={cn("shrink-0 -rotate-90", className)}>
      <circle cx="8" cy="8" r={RING_RADIUS} className="stroke-muted-foreground/30 dark:stroke-muted-foreground/25" />
      {percent > 0 ? (
        <circle cx="8" cy="8" r={RING_RADIUS} strokeLinecap="round" strokeDasharray={RING_LENGTH} strokeDashoffset={RING_LENGTH * (1 - percent / 100)} className={RING_TONES[tone]} />
      ) : null}
    </svg>
  );
}

export function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      className={cn(
        "inline-flex h-[calc(var(--thumb-size)*1.5)] w-[calc(var(--thumb-size)*2.75)] shrink-0 cursor-pointer items-center rounded-full p-[calc(var(--thumb-size)/4)] outline-none transition-[background-color,box-shadow] duration-200 [--thumb-size:--spacing(4)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background data-checked:bg-primary data-unchecked:bg-input data-disabled:cursor-not-allowed data-disabled:opacity-64",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="pointer-events-none block size-(--thumb-size) shrink-0 rounded-full bg-background shadow-sm/10 [transition:translate_.15s] data-checked:translate-x-[calc(var(--thumb-size)*1.25)] data-checked:bg-primary-foreground dark:data-unchecked:bg-muted-foreground" />
    </SwitchPrimitive.Root>
  );
}

const fieldClass =
  "w-full min-w-0 rounded-[var(--control-radius)] border border-input bg-popover not-dark:bg-clip-padding px-[calc(--spacing(3)-1px)] text-base text-foreground shadow-xs/5 outline-none transition-shadow placeholder:text-placeholder focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/24 disabled:opacity-64 dark:bg-input/32 sm:text-sm";

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return <input className={cn(fieldClass, "h-9 sm:h-8", className)} {...props} />;
}

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea className={cn(fieldClass, "min-h-16 py-1.5 font-mono text-xs sm:text-xs", className)} {...props} />;
}

export function Label({ className, ...props }: React.ComponentProps<"label">) {
  return <label className={cn("font-medium text-sm text-foreground", className)} {...props} />;
}
