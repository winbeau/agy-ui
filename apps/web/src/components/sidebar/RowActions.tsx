import { MoreVerticalIcon } from "lucide-react";
import type * as React from "react";
import { useT } from "~/i18n";
import { cn } from "~/lib/utils";

/** A small button that appears on a hovered row. Plain, since a list holds dozens of them. */
export function RowButton({ label, className, ...props }: { label: string } & Omit<React.ComponentProps<"button">, "type">) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={cn(
        "flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-sidebar-row-active hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&_svg]:size-4",
        className,
      )}
    />
  );
}

/** Opens the list's one context menu under the button, as a right click on the row would. */
export function RowMenuButton({ open }: { open: boolean }) {
  const t = useT();
  return (
    <RowButton
      label={t("thread.more")}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={(event) => {
        const { left, bottom } = event.currentTarget.getBoundingClientRect();
        event.currentTarget.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: left, clientY: bottom + 4 }));
      }}
    >
      <MoreVerticalIcon />
    </RowButton>
  );
}
