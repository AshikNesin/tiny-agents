import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Clock } from "lucide-react";
import { Button } from "@groot/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import { cn } from "@groot/ui/lib/utils";
import type { Task } from "../contract";
import { relativeTime } from "../../../client/lib/bot-groups";
import {
  groupSummary,
  itemHref,
  itemTitle,
  itemWho,
  snoozeChoices,
  type AskItem,
} from "./task-inbox";
import { formatDue } from "./task-dates";
import { formatUntil } from "./queries";
import { FROM_HOME, HIGHLIGHT, ROW, StateDot, highlightProps } from "./task-ui";

export function GroupHeader({
  label,
  titles,
  folded,
  onToggle,
  accent,
  action,
}: {
  label: string;
  titles: readonly string[];
  folded: boolean;
  onToggle: () => void;
  accent?: boolean;
  action?: { label: string; run: () => void } | null;
}) {
  return (
    <div className="flex min-h-8 items-center gap-2 pb-1.5">
      <Button
        variant="quiet"
        size="sm"
        onClick={onToggle}
        title={folded ? "Show these" : "Fold to one line"}
        className="-ml-2 min-w-0 flex-1 justify-start gap-1.5"
      >
        <ChevronRight
          className={cn("size-3.5 shrink-0 transition-transform", !folded && "rotate-90")}
          aria-hidden
        />
        <h2
          className={cn(
            "shrink-0 text-xs font-medium",
            accent ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {label}
        </h2>
        <span className="text-muted-foreground/70 shrink-0 text-xs tabular-nums">
          {titles.length}
        </span>
        {folded && <span className="sr-only">, folded</span>}
        {folded && (
          <span className="text-muted-foreground/80 min-w-0 truncate pl-1.5 text-xs font-normal">
            {groupSummary(titles)}
          </span>
        )}
      </Button>
      {action && titles.length > 1 && (
        <Button size="sm" variant="ghost" onClick={action.run}>
          {action.label}
        </Button>
      )}
    </div>
  );
}

export function LaterMenu({
  title,
  open,
  onOpenChange,
  onPick,
}: {
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (until: Date) => void;
}) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`Later: "${title}"`}
            title="Later (h)"
          />
        }
      >
        <Clock aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {open &&
          snoozeChoices(new Date()).map((choice) => (
            <DropdownMenuItem key={choice.label} onSelect={() => onPick(choice.until)}>
              <span className="flex-1">{choice.label}</span>
              <span className="text-muted-foreground pl-6 text-xs">
                {formatUntil(choice.until.getTime())}
              </span>
            </DropdownMenuItem>
          ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export const QUIET_ACTIONS =
  "flex shrink-0 items-center gap-1 sm:opacity-0 sm:transition-opacity sm:group-hover/row:opacity-100 sm:group-focus-within/row:opacity-100 sm:has-[[aria-expanded=true]]:opacity-100 sm:group-data-[highlighted]/row:opacity-100";

export function Who({ name }: { name: string }) {
  return (
    <span className="text-muted-foreground w-28 shrink-0 truncate text-sm max-sm:hidden">
      {name}
    </span>
  );
}

export function Age({ at }: { at: string | null | undefined }) {
  if (!at) return null;
  return (
    <span className="text-muted-foreground/70 w-16 shrink-0 text-right text-xs tabular-nums max-sm:hidden">
      {relativeTime(at)}
    </span>
  );
}

export function NextHint({ label, show }: { label: string; show: boolean | undefined }) {
  if (!show) return null;
  return (
    <span className="text-muted-foreground bg-muted shrink-0 rounded-md px-1.5 py-0.5 text-2xs max-sm:hidden">
      {label} ↵
    </span>
  );
}

export function SnoozedRow({
  item,
  highlighted,
  onWake,
}: {
  item: AskItem;
  highlighted: boolean;
  onWake: () => void;
}) {
  const href = itemHref(item);
  const title = itemTitle(item);
  const text = (
    <span className="flex min-w-0 flex-1 items-baseline gap-3">
      <Who name={itemWho(item)} />
      <span className="truncate text-sm">{title}</span>
    </span>
  );
  return (
    <li
      {...highlightProps(highlighted)}
      className={cn("group/row rounded-lg", highlighted && HIGHLIGHT)}
    >
      <div className={ROW}>
        <StateDot state="waiting" />
        {href ? (
          <Link to={href} state={FROM_HOME} className="flex min-w-0 flex-1">
            {text}
          </Link>
        ) : (
          text
        )}
        <span className="text-muted-foreground/70 shrink-0 text-xs">
          Back {formatUntil(new Date(item.snoozedUntil ?? 0).getTime())}
        </span>
        <Button size="sm" variant="ghost" aria-label={`Bring back "${title}"`} onClick={onWake}>
          Bring back
        </Button>
      </div>
    </li>
  );
}

export function Flag({ task }: { task: Task }) {
  if (task.priority !== "high" && task.priority !== "urgent") return null;
  return (
    <span
      className={cn(
        "shrink-0 text-xs font-medium capitalize",
        task.priority === "urgent" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {task.priority}
    </span>
  );
}

export function Due({ task }: { task: Task }) {
  if (!task.dueAt) return null;
  const overdue = new Date(task.dueAt).getTime() < Date.now();
  return (
    <span className={cn("shrink-0 text-xs", overdue && "text-destructive font-medium")}>
      {overdue ? "Overdue · " : "Due "}
      {formatDue(task.dueAt)}
    </span>
  );
}

export function TitleLine({
  title,
  line,
  strong,
  struck,
  children,
}: {
  title: string;
  line: string;
  strong?: boolean;
  struck?: boolean;
  children?: ReactNode;
}) {
  return (
    <span className="flex min-w-0 flex-col sm:flex-row sm:items-baseline sm:gap-2.5">
      <span
        className={cn(
          "text-sm max-sm:[overflow-wrap:anywhere] sm:max-w-3/5 sm:shrink-0 sm:truncate",
          strong && "font-medium text-foreground",
          struck && "text-muted-foreground line-through",
        )}
      >
        {title}
      </span>
      {(line || children) && (
        <span className="text-muted-foreground flex min-w-0 items-baseline gap-x-2 text-xs sm:text-sm">
          {line && <span className="truncate">{line}</span>}
          {children}
        </span>
      )}
    </span>
  );
}
