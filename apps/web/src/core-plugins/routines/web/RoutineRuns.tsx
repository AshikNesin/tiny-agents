import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { cn } from "@groot/ui/lib/utils";
import { Markdown } from "../../../client/lib/markdown";
import { routineRunLabels } from "../../../shared/machines/routine-run";
import { MachineStatusBadge } from "../../../client/components/MachineStatusBadge";
import type { RoutineRunCard } from "../../../client/lib/chat-types";
import { DEFAULT_TIME_ZONE, formatIn, isTimeZone } from "../../../shared/time-zone";
import { SCHEDULED_PATH } from "../../../shared/app-links";

const localZone = (() => {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zone && isTimeZone(zone) ? zone : DEFAULT_TIME_ZONE;
})();

const timeOfDay = new Intl.DateTimeFormat("en-GB", {
  timeZone: localZone,
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const blockedRun = (run: RoutineRunCard) => run.status === "needs_you";
const failedRun = (run: RoutineRunCard) => run.status === "failed";

export function RoutineRuns({ runs }: { runs: RoutineRunCard[] }) {
  const [open, setOpen] = useState(false);
  const latest = runs[runs.length - 1];
  const names = new Set(runs.map((run) => run.routineName));
  const failed = runs.filter(failedRun).length;
  const blocked = runs.filter(blockedRun).length;
  return (
    <div data-testid="routine-runs" className="flex flex-col items-start gap-1.5">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        title={formatIn(latest.finishedAt, localZone)}
        className="text-muted-foreground hover:text-foreground inline-flex min-h-6 max-w-full items-center gap-1.5 rounded-md text-ui"
      >
        <ChevronRight
          className={cn("size-3.5 shrink-0 transition-transform", open && "rotate-90")}
          aria-hidden
        />
        <span className="truncate">
          {names.size === 1 ? latest.routineName : `${names.size} schedules`}
        </span>
        <span aria-hidden>·</span>
        {runs.length === 1 ? (
          <MachineStatusBadge plain status={latest.status} labels={routineRunLabels} />
        ) : (
          <>
            <span>ran {runs.length}×</span>
            {failed > 0 && <span className="text-destructive">{failed} failed</span>}
            {blocked > 0 && (
              <span className="text-warning">
                {blocked} need{blocked === 1 ? "s" : ""} attention
              </span>
            )}
          </>
        )}
        <span aria-hidden>·</span>
        <span className="shrink-0">
          {runs.length > 1 ? "last " : ""}
          {timeOfDay.format(new Date(latest.finishedAt))}
        </span>
      </button>
      {open && (
        <div className="border-border ml-1.5 w-full space-y-3 border-l pl-3.5 text-xs">
          {[...runs].reverse().map((run) => (
            <RunDetail key={run.id} run={run} showName={names.size > 1} />
          ))}
          <Link to={SCHEDULED_PATH} className="text-muted-foreground hover:text-foreground block">
            Open schedules
          </Link>
        </div>
      )}
    </div>
  );
}

function RunDetail({ run, showName }: { run: RoutineRunCard; showName: boolean }) {
  return (
    <div className="space-y-1" data-testid="routine-run" data-status={run.status}>
      <p className="text-muted-foreground">
        {timeOfDay.format(new Date(run.finishedAt))}
        {showName ? ` · ${run.routineName}` : ""}
        {" · "}
        <MachineStatusBadge plain status={run.status} labels={routineRunLabels} />
        {run.trigger === "manual" ? " · run now" : ""}
      </p>
      {run.output && (
        <div className="chat-md text-foreground min-w-0">
          <Markdown>{run.output}</Markdown>
        </div>
      )}
      {run.error && (
        <p className={blockedRun(run) ? "text-warning" : "text-destructive"}>{run.error}</p>
      )}
    </div>
  );
}
