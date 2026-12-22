import type {
  HandoffVerification,
  PullFacts,
  WorkerReport,
} from "../../../shared/api/handoff-result";
import { errorText } from "@tiny-agents/std";

export const RUN_DEADLINE_MS = 6 * 60 * 60_000;
export const RUN_DEADLINE_TEXT = "6h";

export const pastDeadline = (startedAt: Date, now: Date): boolean =>
  now.getTime() - startedAt.getTime() >= RUN_DEADLINE_MS;

export interface PullReader {
  read(url: string): Promise<PullFacts>;
}

export class GitHubUnreadable extends Error {}

export type Verdict =
  | { kind: "pending"; verification: HandoffVerification }
  | {
      kind: "final";
      status: WorkerReport["status"];
      reason: string | null;
      verification: HandoffVerification | null;
    };

function oneLine(text: string): string {
  return text.replaceAll(/\s*\n\s*/g, " ").trim();
}

function reasonOf(error: unknown): string {
  const text = oneLine(errorText(error));
  return text || "it gave no reason";
}

export async function verifyReport(
  report: WorkerReport,
  reader: PullReader,
  options: { pastDeadline: boolean },
): Promise<Verdict> {
  const unchanged = { kind: "final", status: report.status, reason: null } as const;
  if (report.pullRequests.length === 0) return { ...unchanged, verification: null };
  const checkedAt = Date.now();
  let pulls: PullFacts[];
  try {
    pulls = await Promise.all(report.pullRequests.map((pull) => reader.read(pull.url)));
  } catch (error) {
    return {
      ...unchanged,
      verification: { state: "unchecked", checkedAt, reason: reasonOf(error) },
    };
  }
  const checked: HandoffVerification = { state: "checked", checkedAt, pulls };
  if (report.status !== "done") return { ...unchanged, verification: checked };

  const wrong: string[] = [];
  const waiting: string[] = [];
  report.pullRequests.forEach((claim, index) => {
    const fact = pulls[index]!;
    if (fact.state === "merged") return;
    if (fact.ci === "red") wrong.push(`CI is red on ${fact.url}`);
    else if (fact.autoMerge && fact.state === "open") {
      waiting.push(`auto-merge has not merged ${fact.url}`);
    } else if (claim.merged) {
      wrong.push(`it was reported merged, but GitHub shows ${fact.url} ${fact.state}`);
    } else if (fact.ci === "pending") waiting.push(`CI is still running on ${fact.url}`);
  });
  if (wrong.length > 0) {
    return { kind: "final", status: "needs_user", reason: wrong.join("; "), verification: checked };
  }
  if (waiting.length === 0) return { ...unchanged, verification: checked };
  if (!options.pastDeadline) {
    return { kind: "pending", verification: { state: "checking", checkedAt, pulls } };
  }
  return {
    kind: "final",
    status: "needs_user",
    reason: `${waiting.join("; ")} after ${RUN_DEADLINE_TEXT}`,
    verification: checked,
  };
}
