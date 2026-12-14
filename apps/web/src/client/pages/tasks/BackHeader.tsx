import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Menu } from "lucide-react";
import { Button } from "@groot/ui/button";
import { useUiStore } from "../../store/ui";

export function BackHeader({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  const setMobileOpen = useUiStore((s) => s.setMobileOpen);
  return (
    <header className="border-border flex min-h-13 shrink-0 flex-wrap items-center gap-1 border-b px-2 py-1.5 sm:px-3">
      <Button
        variant="ghost"
        size="icon-sm"
        className="shrink-0 md:hidden"
        onClick={() => setMobileOpen(true)}
        aria-label="Open menu"
      >
        <Menu />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        className="shrink-0"
        aria-label="Back to Home"
        render={<Link to="/tasks" />}
      >
        <ArrowLeft />
      </Button>
      <div className="min-w-0 flex-[1_1_12rem] px-1">{children}</div>
      {actions}
    </header>
  );
}
