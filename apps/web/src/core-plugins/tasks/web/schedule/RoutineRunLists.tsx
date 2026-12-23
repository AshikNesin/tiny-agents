import type { RoutineRun } from "../../../routines/contract";
import { routineRunLabels } from "../../../../shared/machines/routine-run";
import { MachineStatusBadge } from "../../../../client/components/MachineStatusBadge";
import { formatDuration, formatTokens } from "../../../../client/lib/format";
import { Markdown } from "../../../../client/lib/markdown";
import { formatIn } from "../../../../shared/routines-schedule";
import { ROW_LIST, SectionLabel } from "../task-ui";
import { browserTimeZone } from "./routine-form";

function durationMs(run: RoutineRun): number | null {
  if (!run.startedAt || !run.finishedAt) return null;
  const ms = new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime();
  return ms >= 0 ? ms : null;
}

export function RecentRuns({ runs }: { runs: RoutineRun[] }) {
  return (
    <section aria-label="Recent runs">
      <SectionLabel label="Recent runs" />
      <ul role="list" className={ROW_LIST}>
        {runs.map((run) => (
          <li key={run.id} className="px-2 py-2.5">
            <div className="flex items-center gap-3">
              <span className="min-w-0 flex-1 truncate text-sm">
                {run.routineName ?? "Schedule"}
              </span>
              <MachineStatusBadge
                plain
                status={run.status}
                labels={routineRunLabels}
                className="shrink-0 text-xs"
              />
            </div>
            <p className="text-muted-foreground line-clamp-2 text-xs">
              {formatIn(run.scheduledFor, browserTimeZone())}
              {durationMs(run) !== null &&
                ` · took ${formatDuration(durationMs(run)!, { precision: "seconds" })}`}
              {run.tokens != null && run.tokens > 0 && ` · ${formatTokens(run.tokens)} tokens`}
              {" · "}
              <span>{run.trigger}</span>
              {run.error && (
                <>
                  {" · "}
                  <span className={run.status === "failed" ? "text-destructive" : "text-warning"}>
                    {run.error}
                  </span>
                </>
              )}
            </p>
            {run.output && (
              <div className="chat-md code-md text-muted-foreground mt-1 line-clamp-2 min-w-0">
                <Markdown>{run.output}</Markdown>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
