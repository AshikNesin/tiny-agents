import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@groot/ui/lib/utils";

export function MoreOptions({
  label = "More options",
  open,
  onOpenChange,
  className,
  children,
}: {
  label?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <details
      className={cn("group/more", className)}
      open={open || undefined}
      onToggle={(event) => onOpenChange?.(event.currentTarget.open)}
    >
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded-md text-sm text-muted-foreground outline-none select-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        <ChevronRight
          aria-hidden
          className="size-4 transition-transform group-open/more:rotate-90"
        />
        {label}
      </summary>
      <div className="mt-3 space-y-4">{children}</div>
    </details>
  );
}
