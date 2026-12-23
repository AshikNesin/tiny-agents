import type { OrchestratorOutput } from "@tiny-agents/t3code";
import type { WorkerReport } from "../../../shared/api/handoff-result";
import { pastDeadline } from "./handoffs.verify";
import { t3code } from "./t3code.client";

export interface SentRun {
  threadId: string;
  runId: string;
  startedAt: Date;
}

export type RunNews =
  | { state: "report"; report: WorkerReport }
  | { state: "lost"; note: string }
  | { state: "no_answer" }
  | { state: "waiting" };

function reportOfOutput(output: OrchestratorOutput): WorkerReport {
  return {
    status: output.status,
    summary: output.summary,
    ...(output.question?.trim() ? { question: output.question.trim() } : {}),
    threads: output.threads,
    pullRequests: output.pullRequests,
    checks: output.checks ?? [],
  };
}

export async function followRun(run: SentRun, now: Date): Promise<RunNews> {
  const reading = await t3code().read(run.threadId, run.runId);
  if (reading.state === "output")
    return { state: "report", report: reportOfOutput(reading.output) };
  if (reading.state === "lost") return reading;
  return { state: pastDeadline(run.startedAt, now) ? "no_answer" : "waiting" };
}
