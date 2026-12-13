import { Link2, Pencil, Play, Repeat, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@groot/ui/button";
import { Card } from "@groot/ui/card";
import { cn } from "@groot/ui/lib/utils";
import { Switch } from "@groot/ui/switch";
import type { Routine } from "../../../../shared/api/routines";
import { formatIn } from "../../../../shared/routines-schedule";
import {
  ROUTINE_NEEDS_ATTENTION,
  routineState,
  type RoutineState,
} from "../../../../shared/machines/routine";
import type { StatusLabels } from "../../../../shared/machines/status-label";
import { MachineStatusBadge } from "../../../components/MachineStatusBadge";

const routineStateLabels: StatusLabels<RoutineState> = {
  scheduled: { label: "Scheduled", tone: "neutral" },
  struggling: { label: "Needs attention", tone: "warning" },
  auto_paused: { label: "Needs attention", tone: "warning" },
  done: { label: "Done", tone: "neutral" },
  paused: { label: "Paused", tone: "neutral" },
};

export function RoutineCard({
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
  const manual = routine.schedule.kind === "manual";
  const state = routineState(routine);
  const autoPaused = state === "auto_paused";
  const blocked = state === "struggling";
  return (
    <Card>
      <div className="flex items-start gap-3 px-4 pt-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Repeat className="size-4 shrink-0 text-muted-foreground" />
            <p className="truncate text-sm font-medium">{routine.name}</p>
            {ROUTINE_NEEDS_ATTENTION.has(state) && (
              <MachineStatusBadge status={state} labels={routineStateLabels} className="shrink-0" />
            )}
          </div>
          <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {routine.botName} · {routine.scheduleDescription}
          </p>
          {autoPaused ? (
            <p className="mt-1 text-xs text-warning">{routine.pausedReason}</p>
          ) : (
            <p
              className={cn(
                "mt-1 text-xs",
                routine.enabled ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {routine.enabled && manual
                ? routine.hasHook
                  ? "Runs when you start it or its webhook URL is called"
                  : "Runs when you start it"
                : routine.enabled && routine.nextRunAt
                  ? `Next run ${formatIn(routine.nextRunAt, routine.timeZone)}`
                  : routine.done
                    ? "Done · edit to pick a new time"
                    : "Paused"}
            </p>
          )}
          {routine.check && (
            <p className="mt-1 text-xs text-muted-foreground [overflow-wrap:anywhere]">
              Only when {routine.check.url} changes
              {routine.lastCheckedAt
                ? ` · checked ${formatIn(routine.lastCheckedAt, routine.timeZone)}`
                : ""}
            </p>
          )}
          {blocked && (
            <p className="mt-1 text-xs text-warning">
              {routine.blockedStreak === 1
                ? "The last run went wrong."
                : `The last ${routine.blockedStreak} runs went wrong.`}{" "}
              It pauses after 3 in a row.
            </p>
          )}
        </div>
        <Switch
          checked={routine.enabled}
          disabled={busy || routine.done}
          onCheckedChange={onToggle}
          aria-label={routine.enabled ? `Pause ${routine.name}` : `Resume ${routine.name}`}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 px-4 pb-4">
        {autoPaused && (
          <Button variant="outline" size="sm" onClick={onResume} disabled={busy}>
            <RotateCcw className="size-3.5" />
            Resume
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={onRunNow} disabled={busy}>
          <Play className="size-3.5" />
          Run now
        </Button>
        {(manual || routine.hasHook) && (
          <Button variant="outline" size="sm" onClick={onHook} disabled={busy}>
            <Link2 className="size-3.5" />
            Webhook URL
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={onEdit}>
          <Pencil className="size-3.5" />
          Edit
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive"
          onClick={onDelete}
          disabled={busy}
        >
          <Trash2 className="size-3.5" />
          Delete
        </Button>
      </div>
    </Card>
  );
}
