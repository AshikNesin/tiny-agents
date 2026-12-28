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
import type { Routine } from "../../../routines/contract";
import { ROW } from "../task-ui";
import { formatIn } from "../../../../shared/time-zone";
import { routineTroubleAsks } from "../../../../shared/task-state";
import { friendlySchedule, routineState } from "../../../routines/web/public";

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

const DAY_MS = 24 * 60 * 60 * 1000;

function dayOf(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(date);
}

function whenIn(value: string, timeZone: string, now: Date): string {
  const date = new Date(value);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  const day = dayOf(date, timeZone);
  if (day === dayOf(now, timeZone)) return `today ${time}`;
  if (day === dayOf(new Date(now.getTime() + DAY_MS), timeZone)) return `tomorrow ${time}`;
  if (day === dayOf(new Date(now.getTime() - DAY_MS), timeZone)) return `yesterday ${time}`;
  const dated = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(date);
  return `${dated} ${time}`;
}

function troubleLine(routine: Routine, now: Date): { text: string; asks: boolean } | null {
  const trouble = routine.lastTrouble;
  if (!routine.enabled || routine.blockedStreak === 0 || !trouble) return null;
  const asks = routineTroubleAsks({
    status: trouble.status,
    streak: routine.blockedStreak,
    paused: false,
  });
  if (asks) return { text: `In Needs you · ${nextLine(routine)}`, asks };
  const failed = `Failed once ${whenIn(trouble.at, routine.timeZone, now).replace(/^today /, "at ")}`;
  const text = routine.nextRunAt
    ? `${failed} · runs again ${whenIn(routine.nextRunAt, routine.timeZone, now)}`
    : failed;
  return { text, asks };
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
  const trouble = troubleLine(routine, new Date());
  return (
    <li className={cn(ROW, "relative")}>
      <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 text-sm">
            <button
              type="button"
              onClick={onEdit}
              aria-label={`Edit ${routine.name}`}
              className="truncate text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
            >
              {routine.name}
            </button>
            {(autoPaused || trouble?.asks) && (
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
        </div>
        <p
          className={cn(
            "text-xs sm:max-w-56 sm:shrink-0 sm:text-right",
            autoPaused ? "text-warning" : "text-muted-foreground/70",
          )}
        >
          {autoPaused ? routine.pausedReason : (trouble?.text ?? nextLine(routine))}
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
