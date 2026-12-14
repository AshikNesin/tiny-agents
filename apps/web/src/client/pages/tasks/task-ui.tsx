import { cn } from "@groot/ui/lib/utils";
import type { TaskState } from "../../../shared/task-state";

export const ROW = "flex min-h-11 items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-muted/60";

export const ROW_LIST = "divide-y divide-border";

export const QUIET_SELECT =
  "h-7 w-auto max-w-48 gap-1 rounded-lg border-transparent bg-transparent px-2 py-0 text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground dark:bg-transparent dark:hover:bg-muted/50";

const DOT: Record<TaskState, string> = {
  needs_you: "bg-warning",
  working: "bg-info animate-pulse",
  review: "bg-success",
  waiting: "bg-muted-foreground/50",
  suggested: "bg-muted-foreground/50",
  todo: "bg-muted-foreground/50",
  done: "bg-muted-foreground/50",
};

export function StateDot({ state }: { state: TaskState }) {
  return (
    <span className="flex w-4 shrink-0 justify-center" aria-hidden>
      <span className={cn("size-1.5 rounded-full", DOT[state])} />
    </span>
  );
}

export function SectionLabel({ label, count }: { label: string; count?: number }) {
  return (
    <div className="flex items-center gap-1.5 px-2 pb-1.5">
      <h2 className="text-muted-foreground text-xs font-medium">{label}</h2>
      {count !== undefined && (
        <span className="text-muted-foreground/70 text-xs tabular-nums">{count}</span>
      )}
    </div>
  );
}
