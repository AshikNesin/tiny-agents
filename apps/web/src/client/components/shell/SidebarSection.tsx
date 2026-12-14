import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@groot/ui/lib/utils";
import { useUiStore } from "../../store/ui";
import { SIDEBAR_ROW } from "./SidebarFrame";

export function SidebarSection({
  title,
  action,
  className,
  children,
}: {
  title: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const folded = useUiStore((s) => s.foldedSections.includes(title));
  const toggleSection = useUiStore((s) => s.toggleSection);
  return (
    <section aria-label={title} className={cn("px-2 pb-3", className)}>
      <div className="group/heading flex h-7 items-center justify-between">
        <h2>
          <button
            type="button"
            aria-expanded={!folded}
            onClick={() => toggleSection(title)}
            className="text-muted-foreground/80 hover:text-sidebar-foreground focus-visible:ring-sidebar-ring flex h-6 items-center gap-1 rounded-md px-2 text-xs font-medium outline-none select-none focus-visible:ring-1"
          >
            {title}
            <ChevronRight
              aria-hidden
              className={cn(
                "size-3 opacity-0 transition-[transform,opacity] group-hover/heading:opacity-100",
                folded ? "opacity-100" : "rotate-90",
              )}
            />
          </button>
        </h2>
        {action}
      </div>
      {!folded && children}
    </section>
  );
}

export function MoreRow({
  hidden,
  expanded,
  onToggle,
}: {
  hidden: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn(SIDEBAR_ROW, "text-muted-foreground mt-px")}
    >
      {expanded ? "Show less" : `Show ${hidden} more`}
    </button>
  );
}
