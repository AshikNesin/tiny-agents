import { PanelLeft } from "lucide-react";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import { openSidebar } from "../../store/ui";

export function NavButton({ className }: { className?: string }) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      onClick={openSidebar}
      aria-label="Open menu"
      className={cn(
        "-ml-1 shrink-0 md:hidden md:in-data-[sidebar=collapsed]:inline-flex",
        className,
      )}
    >
      <PanelLeft className="size-4" />
    </Button>
  );
}
