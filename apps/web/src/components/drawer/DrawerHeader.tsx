import type * as React from "react";
import { cn } from "~/lib/utils";

/** Toolbar of one side panel tab. It is a size container: children use `@max-[…]` variants to give
 * way in a narrow panel. */
export function DrawerHeader({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("@container flex h-10 shrink-0 items-center gap-2 border-b ps-4 pe-2", className)}>{children}</div>;
}
