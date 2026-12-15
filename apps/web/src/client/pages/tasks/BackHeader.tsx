import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Button } from "@groot/ui/button";
import { useLeaveTask } from "./task-ui";

export function BackHeader({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  const { fromHome, leave } = useLeaveTask();
  return (
    <header className="border-border flex min-h-12 shrink-0 items-center gap-2 border-b px-3 py-1.5 sm:px-4">
      <Button
        variant="ghost"
        size="icon-sm"
        className="-ml-1 shrink-0"
        aria-label="Back to Home"
        {...(fromHome ? { onClick: leave } : { render: <Link to="/tasks" /> })}
      >
        <ArrowLeft />
      </Button>
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
    </header>
  );
}
