import { eq } from "drizzle-orm";
import { bots, db, type HandoffRow } from "../../db";
import { followRun } from "./handoffs.follow";
import {
  handoffById,
  markUnsent,
  recordRun,
  runBySendKey,
  runsOf,
  stoppingHandoff,
} from "./handoffs.store";
import { pastDeadline } from "./handoffs.verify";
import type { CodingWorker } from "./handoffs.worker";
import { isT3CodeDown, t3code } from "./t3code.client";

const FROM = "T3 Code";

function unsentMessage(error: unknown): string {
  const reason = error instanceof Error ? error.message : String(error);
  return `T3 Code is offline or not set up, and the sandbox could not take this coding task instead (it needs a sandbox and repo as owner/name), so it was not started. ${reason} Tell the owner. tiny-agents sends it once T3 Code answers again, so do not start it again.`;
}

export async function resend(row: HandoffRow): Promise<HandoffRow | { error: string }> {
  const bot = await db.query.bots.findFirst({
    where: eq(bots.id, row.botId),
    columns: { name: true },
  });
  return send(row, bot?.name ?? "a bot");
}

async function send(row: HandoffRow, requester: string): Promise<HandoffRow | { error: string }> {
  try {
    const sent = await t3code().start({
      requestId: row.id,
      brief: row.brief,
      requester,
      ...(row.repo ? { repo: row.repo } : {}),
    });
    recordRun(row.id, { sendKey: row.id, ...sent });
  } catch (error) {
    if (!isT3CodeDown(error)) throw error;
    const reason = unsentMessage(error);
    await markUnsent(row.id, reason);
    return { error: reason };
  }
  return (await handoffById(row.id)) ?? row;
}

async function followUp(
  row: HandoffRow,
  message: string,
  key: string,
): Promise<{ error: string } | undefined> {
  if (row.status === "starting" || row.status === "unsent") {
    return { error: `${row.id} has not reached T3 Code yet. It is sent once T3 Code answers.` };
  }
  if (row.status === "stopping") {
    return { error: `${row.id} is being stopped. Send this once it shows stopped.` };
  }
  const sendKey = `${row.id}-reply-${key}`;
  if (await runBySendKey(sendKey)) return undefined;
  const first = (await runsOf(row.id))[0];
  if (!first) return { error: `${row.id} never reached T3 Code. Start it again with code_start.` };
  try {
    const sent = await t3code().reply(first.threadId, row.id, message, sendKey);
    recordRun(row.id, { sendKey, threadId: first.threadId, runId: sent.runId });
  } catch (error) {
    if (!isT3CodeDown(error)) throw error;
    return {
      error: `T3 Code could not be reached, so the message was not sent. ${error instanceof Error ? error.message : String(error)} Tell the owner, and try again later.`,
    };
  }
  return undefined;
}

async function stop(row: HandoffRow): Promise<{ stopping: boolean } | { error: string }> {
  if (row.status !== "running" && row.status !== "needs_user") return { stopping: false };
  const last = (await runsOf(row.id)).at(-1);
  if (!last) return { stopping: false };
  const sendKey = `${row.id}-cancel-${last.id}`;
  try {
    const sent = await t3code().cancel(last.threadId, row.id, sendKey);
    return {
      stopping: stoppingHandoff(row.id, { sendKey, threadId: last.threadId, runId: sent.runId }),
    };
  } catch (error) {
    if (!isT3CodeDown(error)) throw error;
    return {
      error: `T3 Code could not be told to stop it. ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export const t3Worker: CodingWorker = {
  voice: () => ({
    from: FROM,
    ranIn: null,
    words: `${FROM}'s own words`,
    checks: `Checks ${FROM} says it ran`,
    rest: "the rest is in T3 Code",
  }),

  async start(row, requester) {
    if (row.status === "unsent") return { error: row.summary ?? unsentMessage("") };
    return row.status === "starting" ? send(row, requester) : row;
  },

  send: followUp,
  stop,

  async news(run) {
    const now = new Date();
    try {
      return await followRun({ ...run, startedAt: run.createdAt }, now);
    } catch (error) {
      if (pastDeadline(run.createdAt, now)) return { state: "no_answer" };
      throw error;
    }
  },
};
