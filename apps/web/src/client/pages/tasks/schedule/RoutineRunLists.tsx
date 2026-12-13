import { Link } from "react-router-dom";
import { Clock, Zap } from "lucide-react";
import { Card } from "@groot/ui/card";
import { Badge } from "@groot/ui/badge";
import { listRowClass } from "@groot/ui/list-row";
import { cn } from "@groot/ui/lib/utils";
import { Section } from "@groot/shell/components/layout/Section";
import type { RoutineRun } from "../../../../shared/api/routines";
import { routineRunLabels } from "../../../../shared/machines/routine-run";
import { MachineStatusBadge } from "../../../components/MachineStatusBadge";
import { formatDuration, formatTokens } from "../../../lib/format";
import { Markdown } from "../../../lib/markdown";
import { formatIn } from "../../../../shared/routines-schedule";
import { browserTimeZone } from "./routine-form";

function durationMs(run: RoutineRun): number | null {
  if (!run.startedAt || !run.finishedAt) return null;
  const ms = new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime();
  return ms >= 0 ? ms : null;
}

export function RecentRuns({ runs }: { runs: RoutineRun[] }) {
  return (
    <Section title="Recent runs">
      <Card className="divide-y overflow-hidden p-0">
        <ul role="list">
          {runs.map((run) => (
            <li key={run.id} className={cn(listRowClass, "flex-col items-start")}>
              <div className="flex w-full items-center gap-3">
                <MachineStatusBadge status={run.status} labels={routineRunLabels} />
                <span className="min-w-0 flex-1 truncate text-sm">
                  {run.routineName ?? "Routine"}
                </span>
                <Badge variant="outline">
                  {run.trigger === "manual" ? (
                    <Zap className="size-3" />
                  ) : (
                    <Clock className="size-3" />
                  )}
                  {run.trigger}
                </Badge>
              </div>
              <p className="line-clamp-2 w-full text-xs text-muted-foreground">
                {formatIn(run.scheduledFor, browserTimeZone())}
                {durationMs(run) !== null &&
                  ` · took ${formatDuration(durationMs(run)!, { precision: "seconds" })}`}
                {run.tokens != null && run.tokens > 0 && ` · ${formatTokens(run.tokens)} tokens`}
                {run.conversationId && (
                  <>
                    {" · "}
                    <Link
                      to={`/traces/${run.conversationId}`}
                      className="underline-offset-2 hover:text-foreground hover:underline"
                    >
                      View trace
                    </Link>
                  </>
                )}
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
                <div className="chat-md code-md line-clamp-2 w-full min-w-0 text-muted-foreground">
                  <Markdown>{run.output}</Markdown>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </Section>
  );
}
