import { listRowClass } from "@groot/ui/list-row";
import { cn } from "@groot/ui/lib/utils";
import { Link } from "react-router-dom";
import { CalendarClock } from "lucide-react";
import { Card } from "@groot/ui/card";
import { EmptyState } from "@groot/ui/empty-state";
import { formatRelativeTime } from "@groot/shell/lib/date.utils";
import type { Routine } from "../../../shared/api/routines";

export function scheduledFor(routines: Routine[] | undefined, botId: string | null): Routine[] {
  return (routines ?? []).filter(
    (routine) => routine.enabled && !routine.done && (botId === null || routine.botId === botId),
  );
}

export function TaskScheduled({ routines }: { routines: Routine[] }) {
  if (routines.length === 0) {
    return (
      <EmptyState
        icon={CalendarClock}
        title="Nothing is scheduled"
        description="Work a bot does on a schedule shows here."
      />
    );
  }
  return (
    <Card className="overflow-hidden p-0">
      <ul role="list" aria-label="Scheduled work" className="divide-y">
        {routines.map((routine) => (
          <li key={routine.id}>
            <Link to="/routines" className={cn(listRowClass, "items-start")}>
              <CalendarClock className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block text-sm leading-6 [overflow-wrap:anywhere]">
                  {routine.name}
                </span>
                <span className="text-muted-foreground flex flex-wrap gap-x-3 text-xs">
                  <span>{routine.scheduleDescription}</span>
                  {routine.nextRunAt && <span>Next {formatRelativeTime(routine.nextRunAt)}</span>}
                </span>
              </span>
              <span className="text-muted-foreground mt-1 shrink-0 text-xs">{routine.botName}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}
