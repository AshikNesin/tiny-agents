import type { ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Card } from "@groot/ui/card";
import { cn } from "@groot/ui/lib/utils";
import { isEditable } from "@groot/ui/hotkeys";
import type { TaskPhase } from "../../../shared/task-state";

export const FROM_HOME = { from: "home" } as const;

export function useLeaveTask(): { fromHome: boolean; leave: () => void } {
  const navigate = useNavigate();
  const state: unknown = useLocation().state;
  const fromHome =
    typeof state === "object" && state !== null && "from" in state && state.from === "home";
  return {
    fromHome,
    leave: () => (fromHome ? void navigate(-1) : void navigate("/tasks", { replace: true })),
  };
}

export const ROW = "flex min-h-11 items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-muted/60";

export const ROW_LIST = "divide-y divide-border";

export const TRIAGE_LIST = "flex flex-col gap-2.5";

export const HIGHLIGHT = "bg-muted/50 outline-none ring-2 ring-primary/60";

export const INBOX_LIST = "data-inbox";

function showHighlighted(node: HTMLElement | null) {
  if (!node) return;
  node.scrollIntoView?.({ block: "nearest" });
  const active = document.activeElement;
  const free =
    !active ||
    active === document.body ||
    (active.closest(`[${INBOX_LIST}]`) !== null && !isEditable(active));
  if (free) node.focus({ preventScroll: true });
}

export function highlightProps(highlighted: boolean | undefined) {
  if (!highlighted) return {};
  return { "data-highlighted": true, tabIndex: -1, ref: showHighlighted };
}

export function TriageCard({
  className,
  highlighted,
  children,
}: {
  className?: string;
  highlighted?: boolean;
  children: ReactNode;
}) {
  return (
    <li {...highlightProps(highlighted)} className={cn("rounded-xl", highlighted && HIGHLIGHT)}>
      <Card
        className={cn(
          "gap-0 overflow-hidden rounded-xl border border-border/80 py-0 ring-0",
          className,
        )}
      >
        {children}
      </Card>
    </li>
  );
}

export const QUIET_SELECT =
  "h-7 w-auto max-w-48 gap-1 rounded-lg border-transparent bg-transparent px-2 py-0 text-ui text-muted-foreground hover:bg-muted hover:text-foreground dark:bg-transparent dark:hover:bg-muted/50";

type Dot = TaskPhase | "ask" | "unread";

const DOT: Record<Dot, string> = {
  ask: "bg-warning",
  unread: "bg-primary",
  running: "bg-info animate-pulse",
  reported: "bg-success",
  failed: "bg-destructive",
  waiting: "bg-muted-foreground/50",
  stopped: "bg-muted-foreground/50",
  todo: "bg-muted-foreground/50",
  done: "bg-muted-foreground/50",
};

export function StateDot({ state, label }: { state: Dot; label?: string }) {
  return (
    <span className="flex w-4 shrink-0 justify-center" aria-hidden={label ? undefined : true}>
      <span className={cn("size-1.5 rounded-full", DOT[state])} />
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}

export function SectionLabel({
  label,
  count,
  accent,
}: {
  label: string;
  count?: number;
  accent?: "warning";
}) {
  return (
    <div className="flex items-center gap-1.5 px-1 pb-2">
      {accent === "warning" && (
        <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-hidden />
      )}
      <h2
        className={cn(
          "text-xs font-medium",
          accent === "warning" ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {label}
      </h2>
      {count !== undefined && (
        <span
          className={cn(
            "text-xs tabular-nums",
            accent === "warning"
              ? "rounded-full bg-warning/15 px-1.5 py-0.5 text-2xs leading-none font-medium text-warning"
              : "text-muted-foreground/70",
          )}
        >
          {count}
        </span>
      )}
    </div>
  );
}
