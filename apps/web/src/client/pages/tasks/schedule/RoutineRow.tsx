import { MoreHorizontal } from "lucide-react";
import { Button } from "@groot/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import { cn } from "@groot/ui/lib/utils";
import { Switch } from "@groot/ui/switch";
import type { Routine } from "../../../../shared/api/routines";
import { formatIn, friendlySchedule } from "../../../../shared/routines-schedule";
import { ROUTINE_NEEDS_ATTENTION, routineState } from "../../../../shared/machines/routine";
import { ROW } from "../task-ui";

function nextLine(routine: Routine): string {
  if (routine.enabled && routine.schedule.kind === "manual") {
    return routine.hasHook
      ? "Runs when you start it or its webhook URL is called"
      : "Runs when you start it";
  }
  if (routine.enabled && routine.nextRunAt) {
    return `Next run ${formatIn(routine.nextRunAt, routine.timeZone)}`;
  }
  return routine.done ? "Done · edit to pick a new time" : "Paused";
}

export function RoutineRow({
  routine,
  busy,
  onEdit,
  onDelete,
  onRunNow,
  onResume,
  onToggle,
  onHook,
}: {
  routine: Routine;
  busy: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onRunNow: () => void;
  onResume: () => void;
  onToggle: (enabled: boolean) => void;
  onHook: () => void;
}) {
  const state = routineState(routine);
  const autoPaused = state === "auto_paused";
  return (
    <li className={cn(ROW, "relative")}>
      <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm">
            <button
              type="button"
              onClick={onEdit}
              aria-label={`Edit ${routine.name}`}
              className="truncate text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring/50"
            >
              {routine.name}
            </button>
            {ROUTINE_NEEDS_ATTENTION.has(state) && (
              <span className="bg-warning/15 text-warning inline-flex h-5 shrink-0 items-center rounded-full px-2 text-xs font-medium">
                Needs attention
              </span>
            )}
          </p>
          <p className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
            {routine.botName} · {friendlySchedule(routine.schedule, routine.timeZone)}
          </p>
          {routine.check && (
            <p className="text-muted-foreground text-xs [overflow-wrap:anywhere]">
              Only when {routine.check.url} changes
              {routine.lastCheckedAt
                ? ` · checked ${formatIn(routine.lastCheckedAt, routine.timeZone)}`
                : ""}
            </p>
          )}
          {state === "struggling" && (
            <p className="text-warning text-xs">
              {routine.blockedStreak === 1
                ? "The last run went wrong."
                : `The last ${routine.blockedStreak} runs went wrong.`}{" "}
              It pauses after 3 in a row.
            </p>
          )}
        </div>
        <p
          className={cn(
            "text-xs sm:max-w-56 sm:shrink-0 sm:text-right",
            autoPaused ? "text-warning" : "text-muted-foreground/70",
          )}
        >
          {autoPaused ? routine.pausedReason : nextLine(routine)}
        </p>
      </div>
      <Switch
        className="relative z-10"
        checked={routine.enabled}
        disabled={busy || routine.done}
        onCheckedChange={onToggle}
        aria-label={routine.enabled ? `Pause ${routine.name}` : `Resume ${routine.name}`}
      />
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className="relative z-10 text-muted-foreground"
              aria-label={`Actions for ${routine.name}`}
            />
          }
        >
          <MoreHorizontal aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {autoPaused && (
            <DropdownMenuItem disabled={busy} onSelect={onResume}>
              Resume
            </DropdownMenuItem>
          )}
          <DropdownMenuItem disabled={busy} onSelect={onRunNow}>
            Run now
          </DropdownMenuItem>
          {(routine.schedule.kind === "manual" || routine.hasHook) && (
            <DropdownMenuItem disabled={busy} onSelect={onHook}>
              Webhook URL
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={onEdit}>Edit</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" disabled={busy} onSelect={onDelete}>
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}
