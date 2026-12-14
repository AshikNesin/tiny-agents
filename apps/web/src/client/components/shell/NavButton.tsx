import { PanelLeft } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import { openSidebar, useUiStore } from "../../store/ui";

export function NeedsYouPill() {
  const count = useUiStore((s) => s.needsYou);
  const { pathname } = useLocation();
  if (count === 0 || pathname === "/tasks") return null;
  return (
    <Link
      to="/tasks"
      className="bg-warning/15 text-warning order-last flex h-6 shrink-0 items-center rounded-full px-2 text-xs font-medium whitespace-nowrap tabular-nums md:hidden"
    >
      {count} {count === 1 ? "needs" : "need"} you
    </Link>
  );
}

export function NavButton({ className }: { className?: string }) {
  return (
    <>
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
      <NeedsYouPill />
    </>
  );
}
