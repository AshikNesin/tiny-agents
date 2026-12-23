import { Boom } from "@groot/core/errors";
import { createId } from "@groot/core/utils/id.utils";
import type {
  OwnerVerdict,
  ProblemData,
  ProblemFix,
  ProblemPlace,
  SelfHealData,
} from "../contract";
import { chatPath, taskPath } from "../../../shared/app-links";
import { fixWaitsForOwner } from "../../../shared/machines/self-heal";
import type { ProblemFixRow, ProblemRow } from "../../../server/db";
import { isT3CodeDown, t3code } from "../../../server/api/t3code/t3code.client";
import { ignoredCount, readStatus, selfHealSettings, t3codeConnected } from "./self-heal.settings";
import {
  decide,
  fixById,
  fixesOf,
  listProblems,
  moveFix,
  problemById,
  reportOf,
  samplesOf,
  titleOf,
} from "./self-heal.store";
import { errorText } from "@tiny-agents/std";

function seenIn(row: ProblemRow): ProblemPlace[] {
  const places = new Map<string, ProblemPlace>();
  for (const { fields } of samplesOf(row)) {
    if (typeof fields.taskId === "string") {
      const path = taskPath(fields.taskId);
      places.set(path, { label: "Open task", path });
    } else if (typeof fields.botId === "string") {
      const path = chatPath(fields.botId);
      places.set(path, { label: "Open chat", path });
    }
  }
  return [...places.values()];
}

function fixView(fix: ProblemFixRow): ProblemFix {
  const report = reportOf(fix);
  return {
    id: fix.id,
    status: fix.status,
    summary: fix.summary,
    question: fix.question,
    threads: report?.threads ?? [],
    pullRequests: report?.pullRequests ?? [],
    sentAt: fix.createdAt,
  };
}

function problemView(row: ProblemRow, fixes: readonly ProblemFixRow[]): ProblemData {
  const fix = fixes.findLast((one) => one.problemId === row.id);
  return {
    id: row.id,
    title: titleOf(row),
    message: row.message,
    place: row.place,
    state: row.state,
    reason: row.reason,
    setting: row.setting,
    byOwner: row.byOwner,
    count: row.count,
    firstSeenAt: row.firstSeenAt,
    lastSeenAt: row.lastSeenAt,
    fix: fix ? fixView(fix) : null,
    seenIn: seenIn(row),
  };
}

export async function viewSelfHeal(): Promise<SelfHealData> {
  const [status, ignored, rows] = await Promise.all([readStatus(), ignoredCount(), listProblems()]);
  const fixes = await fixesOf(rows.map((row) => row.id));
  return {
    settings: selfHealSettings(),
    t3codeReady: t3codeConnected(),
    lastRunAt: status.lastRunAt === null ? null : new Date(status.lastRunAt),
    modelMissed: status.modelMissed,
    ignored,
    problems: rows.map((row) => problemView(row, fixes)),
  };
}

export async function setVerdict(id: string, verdict: OwnerVerdict): Promise<void> {
  const row = await problemById(id);
  if (!row) throw Boom.notFound("No such problem");
  if (!(await decide(row, verdict, new Date()))) {
    throw Boom.conflict("A fix for this problem is under way. Decide once it has ended.");
  }
}

export async function replyToFix(id: string, text: string): Promise<void> {
  const fix = await fixById(id);
  if (!fix) throw Boom.notFound("No such fix");
  if (!fix.threadId || !fixWaitsForOwner(fix.status)) {
    throw Boom.conflict("This fix is not waiting for you");
  }
  try {
    const sent = await t3code().reply(fix.threadId, fix.id, text, `${fix.id}-reply-${createId()}`);
    await moveFix(fix.id, "running", {
      runId: sent.runId,
      runStartedAt: new Date(),
      report: null,
      checkedAt: null,
      question: null,
      toldStatus: null,
    });
  } catch (error) {
    if (!isT3CodeDown(error)) throw error;
    throw Boom.upstreamFailed(
      `T3 Code could not be reached, so the reply was not sent. ${errorText(error)}`,
    );
  }
}
