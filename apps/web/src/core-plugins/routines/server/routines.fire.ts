import { and, eq, sql } from "drizzle-orm";
import { logger } from "@groot/core/logger";
import { REPORT_ROUTINE_BLOCKED, SAVE_ROUTINE_PROGRESS, type ChatState } from "@tiny-agents/agent";
import type { Channel } from "@tiny-agents/plugin";
import { db, routineRuns, routines } from "../../../server/db";
import { UNATTENDED_TOKEN_BUDGET } from "../../../server/api/bots/bots.conversation";
import type { RoutineTrigger } from "../../../shared/machines/routine-run";
import { announceTrouble } from "./routines.cards";
import { notifyRoutineRun, type RoutineRunRef } from "./routines.notifications";
import {
  composeCheckSection,
  parseCheckState,
  publicCheckFetch,
  runCheck,
  type CheckFetch,
} from "./routines.check";
import { bindEvents, composeEventsSection } from "./routines.hooks";
import { composeRunPrompt, routineGuidance } from "./routines.prompt";
import {
  OUTPUT_PREVIEW_CHARS,
  hasRunningRun,
  insertRun,
  judgeReply,
  outcomeOf,
  preview,
  pruneRuns,
  recentResults,
  setRunConversation,
  settleRun,
  toolsUsed,
  type RunsRuntime,
  type StartedRun,
} from "./routines.runs";
import { safeParseEnds, timeZoneOf } from "./routines.schedule";
import {
  clearTrouble,
  disarmRoutine,
  recordTrouble,
  troubleBefore,
  saveCheckState,
  saveTools,
} from "./routines.store";
import { errorText } from "@tiny-agents/std";
import { announceRoutineHealth } from "../../../server/api/plugin-events";

export interface RoutinesHost {
  channel: Channel;
  runtime: RunsRuntime;
  fetch?: CheckFetch;
}

const INTERRUPTED = "Interrupted by a server restart.";
const RUN_TOOLS = [REPORT_ROUTINE_BLOCKED, SAVE_ROUTINE_PROGRESS];
const SAY_STALE_MS = 5 * 60_000;

type RoutineRow = typeof routines.$inferSelect & { bot: { id: string; name: string } };

async function loadRoutine(id: string): Promise<RoutineRow | undefined> {
  return db.query.routines.findFirst({
    where: eq(routines.id, id),
    with: { bot: { columns: { id: true, name: true } } },
  });
}

const refOf = (runId: string, routine: RoutineRow): RoutineRunRef => ({
  runId,
  routineName: routine.name,
  bot: { id: routine.bot.id, name: routine.bot.name },
});

const postedText = (name: string, text: string) => `**${name}**\n\n${text}`;

const postedContext = (name: string, text: string) =>
  `Your routine "${name}" sent the owner this message:\n\n${text}`;

export type FireResult =
  | { kind: "started"; runId: string }
  | { kind: "skipped"; runId: string | undefined; reason: string }
  | { kind: "unchanged" }
  | { kind: "off" };

const askedFor = (trigger: RoutineTrigger) => trigger === "manual" || trigger === "test";

function startRun(
  routine: RoutineRow,
  scheduledFor: Date,
  trigger: RoutineTrigger,
  checkState: unknown,
  now: Date,
): { run: StartedRun; runCount: number } | { skipped: string | undefined } | { off: true } {
  return db.transaction(() => {
    const current = db
      .select({ enabled: routines.enabled })
      .from(routines)
      .where(eq(routines.id, routine.id))
      .get();
    const pausedSince = routine.enabled && !current?.enabled;
    if (!current || (pausedSince && !askedFor(trigger))) return { off: true };
    if (hasRunningRun(routine.id)) {
      const skipped = insertRun(
        { routineId: routine.id, scheduledFor, trigger },
        "skipped",
        { error: "Skipped: the previous run was still working." },
        now,
      );
      return { skipped: skipped?.id };
    }
    const run = insertRun(
      { routineId: routine.id, scheduledFor, trigger },
      "running",
      checkState === undefined ? {} : { checkState },
      now,
    );
    if (!run) return { skipped: undefined };
    const { runCount } = db
      .update(routines)
      .set({ runCount: sql`${routines.runCount} + 1` })
      .where(eq(routines.id, routine.id))
      .returning({ runCount: routines.runCount })
      .get();
    return { run, runCount };
  });
}

export async function fireRoutine(
  host: RoutinesHost,
  routineId: string,
  scheduledFor: Date,
  trigger: RoutineTrigger,
  now: Date = new Date(),
): Promise<FireResult> {
  const routine = await loadRoutine(routineId);
  if (!routine) return { kind: "off" };

  let checkSection = "";
  let checkState: unknown;
  if (routine.check && typeof routine.check === "object" && "url" in routine.check) {
    const check = routine.check as { url: string };
    const previous = parseCheckState(routine.checkState);
    const outcome = await runCheck(check, previous, now, host.fetch ?? publicCheckFetch);
    if (outcome.kind === "failed") {
      const run = insertRun(
        { routineId, scheduledFor, trigger },
        "failed",
        { error: outcome.reason },
        now,
      );
      if (run) await trouble(routine, run.id, "failed", outcome.reason);
      return { kind: "skipped", runId: run?.id, reason: outcome.reason };
    }
    if (outcome.kind === "unchanged" && (trigger === "schedule" || trigger === "check")) {
      await saveCheckState(routine.id, outcome.state);
      return { kind: "unchanged" };
    }
    checkState = outcome.state;
    if (outcome.kind === "changed") checkSection = composeCheckSection(check.url, outcome.body);
  }

  const started = startRun(routine, scheduledFor, trigger, checkState, now);
  if ("off" in started) return { kind: "off" };
  if ("skipped" in started) {
    return {
      kind: "skipped",
      runId: started.skipped,
      reason: "the previous run was still working",
    };
  }
  const { run, runCount } = started;
  await reachedEnd(routine, runCount);
  await pruneRuns(routine.id);

  if (routine.action === "say") {
    await say(host, routine, run, checkState);
    return { kind: "started", runId: run.id };
  }

  const events = trigger === "webhook" ? await bindEvents(routine.id, run.id) : [];
  const timeZone = timeZoneOf(routine);
  const text =
    composeRunPrompt({
      name: routine.name,
      prompt: routine.prompt,
      scheduledFor,
      now,
      timeZone,
      trigger,
      progress: routine.progress,
      recent: await recentResults(routine.id, scheduledFor),
    }) +
    checkSection +
    composeEventsSection(events, timeZone);
  try {
    await host.channel.startUnattended({
      botId: routine.botId,
      requestId: run.requestId,
      text,
      guidance: routineGuidance(),
      budgetTokens: UNATTENDED_TOKEN_BUDGET,
      ...(trigger !== "test" && routine.tools
        ? { tools: [...routine.tools, ...(routine.allowedTools ?? []), ...RUN_TOOLS] }
        : {}),
      ...(routine.allowedTools?.length ? { allow: routine.allowedTools } : {}),
      ...(routine.model ? { model: routine.model } : {}),
      created: (conversationId) => setRunConversation(run.id, conversationId),
    });
  } catch (error) {
    const reason = preview(`The run could not start: ${errorText(error)}`, 500);
    await settleRun(run.id, "failed", { error: reason });
    if (trigger === "test") await failTest(host, routine, run.requestId, reason);
    else await trouble(routine, run.id, "failed", reason);
  }
  return { kind: "started", runId: run.id };
}

async function reachedEnd(routine: RoutineRow, runCount: number): Promise<void> {
  const ends = safeParseEnds(routine.ends);
  if (ends && "afterRuns" in ends && runCount >= ends.afterRuns) {
    await disarmRoutine(routine.id);
  }
}

async function say(
  host: RoutinesHost,
  routine: RoutineRow,
  run: StartedRun,
  checkState: unknown,
): Promise<void> {
  const text = routine.prompt.trim();
  try {
    await host.channel.post({
      botId: routine.botId,
      requestId: run.requestId,
      text: postedText(routine.name, text),
      context: postedContext(routine.name, text),
    });
  } catch (error) {
    const reason = preview(`The message could not be posted: ${errorText(error)}`, 500);
    await settleRun(run.id, "failed", { error: reason });
    await trouble(routine, run.id, "failed", reason);
    return;
  }
  await settleRun(run.id, "delivered", { output: preview(text, OUTPUT_PREVIEW_CHARS) });
  await recovered(routine);
  if (checkState !== undefined) await saveCheckState(routine.id, checkState);
  notifyRoutineRun(refOf(run.id, routine), { status: "delivered", text });
}

async function trouble(
  routine: RoutineRow,
  runId: string,
  status: "failed" | "needs_you",
  reason: string,
): Promise<void> {
  const { streak, pausedReason } = await recordTrouble(routine.id, reason);
  const previous = streak > 1 ? await troubleBefore(routine.id, runId) : null;
  const ref = refOf(runId, routine);
  notifyRoutineRun(ref, { status, reason, streak, previous, pausedReason });
  announceTrouble(runId);
  await announceRoutineHealth({
    state: "trouble",
    routineId: routine.id,
    routineName: routine.name,
    botId: routine.botId,
    reason: pausedReason ?? reason,
    status,
    streak,
    paused: pausedReason !== null,
  });
}

async function recovered(routine: RoutineRow): Promise<void> {
  await clearTrouble(routine.id);
  await announceRoutineHealth({ state: "fine", routineId: routine.id, at: new Date() });
}

type RunningRow = {
  id: string;
  routineId: string;
  requestId: string;
  trigger: RoutineTrigger;
  conversationId: string | null;
  checkState: unknown;
  startedAt: Date | null;
};

function askOnlyTools(rt: RunsRuntime): Set<string> {
  try {
    return new Set(
      rt
        .listCapabilities()
        .flatMap((capability) => capability.tools)
        .filter((tool) => tool.askOnly)
        .map((tool) => tool.name),
    );
  } catch {
    return new Set();
  }
}

async function usedTokens(rt: RunsRuntime, conversationId: number): Promise<number | undefined> {
  try {
    return await rt.usedTokens(conversationId);
  } catch {
    return undefined;
  }
}

async function failTest(
  host: RoutinesHost,
  routine: RoutineRow,
  requestId: string,
  reason: string,
): Promise<void> {
  await db.delete(routines).where(eq(routines.id, routine.id));
  const text =
    `I tried the new routine "${routine.name}" once and it did not work, so I did not keep ` +
    `it. ${reason}`;
  await host.channel.post({
    botId: routine.botId,
    requestId: `${requestId}:test-failed`,
    text: postedText(routine.name, text),
    context: `Your routine "${routine.name}" failed its test run and was removed: ${reason}`,
  });
}

async function settleAnswered(
  host: RoutinesHost,
  run: RunningRow,
  conversationId: number,
  state: ChatState,
): Promise<boolean> {
  const outcome = outcomeOf(state, run.requestId);
  if (outcome.status !== "answered") return false;
  const routine = await loadRoutine(run.routineId);
  if (!routine) return true;
  const tokens = await usedTokens(host.runtime, conversationId);
  const verdict = judgeReply(outcome.reply, {
    ...(tokens !== undefined ? { tokens } : {}),
    budget: UNATTENDED_TOKEN_BUDGET,
    askOnly: askOnlyTools(host.runtime),
  });
  const spent = tokens !== undefined ? { tokens } : {};
  const isTest = run.trigger === "test";

  if (verdict.status === "failed" || verdict.status === "needs_you") {
    if (!(await settleRun(run.id, verdict.status, { error: verdict.reason, ...spent }))) {
      return true;
    }
    if (isTest) await failTest(host, routine, run.requestId, verdict.reason);
    else await trouble(routine, run.id, verdict.status, verdict.reason);
    return true;
  }

  if (isTest) await saveTools(routine.id, toolsUsed(state, run.requestId));
  if (run.checkState !== null && run.checkState !== undefined) {
    await saveCheckState(routine.id, run.checkState);
  }
  await recovered(routine);

  if (verdict.status === "quiet") {
    if (!(await settleRun(run.id, "quiet", spent))) return true;
    if (isTest) {
      const text = "Tried it once: nothing new right now. I'll message you when there is.";
      await host.channel.post({
        botId: routine.botId,
        requestId: `${run.requestId}:reply`,
        text: postedText(routine.name, text),
        context: postedContext(routine.name, text),
      });
    }
    return true;
  }

  if (!verdict.alreadySent) {
    await host.channel.post({
      botId: routine.botId,
      requestId: `${run.requestId}:reply`,
      text: postedText(routine.name, verdict.text),
      context: postedContext(routine.name, verdict.text),
    });
  }
  const output = verdict.text || "(sent with message_owner)";
  if (
    !(await settleRun(run.id, "delivered", {
      output: preview(output, OUTPUT_PREVIEW_CHARS),
      ...spent,
    }))
  ) {
    return true;
  }
  if (!verdict.alreadySent) {
    notifyRoutineRun(refOf(run.id, routine), { status: "delivered", text: verdict.text });
  }
  return true;
}

const runningColumns = {
  id: routineRuns.id,
  routineId: routineRuns.routineId,
  requestId: routineRuns.requestId,
  trigger: routineRuns.trigger,
  conversationId: routineRuns.conversationId,
  checkState: routineRuns.checkState,
  startedAt: routineRuns.startedAt,
} as const;

export interface RoutineRunResolver {
  resolveConversation(conversationId: number, chat?: () => Promise<ChatState>): Promise<number>;
  sweep(now?: Date): Promise<number>;
}

export function createRoutineRunResolver(host: RoutinesHost): RoutineRunResolver {
  const rt = host.runtime;

  async function settle(
    run: RunningRow,
    conversationId: number,
    chat: () => Promise<ChatState>,
  ): Promise<boolean> {
    try {
      return await settleAnswered(host, run, conversationId, await chat());
    } catch (error) {
      logger.warn({ error, runId: run.id }, "Settling a routine run failed; will retry");
      return false;
    }
  }

  return {
    async resolveConversation(conversationId, chat = () => rt.readChat(conversationId)) {
      const rows = await db
        .select(runningColumns)
        .from(routineRuns)
        .where(
          and(
            eq(routineRuns.status, "running"),
            eq(routineRuns.conversationId, String(conversationId)),
          ),
        );
      let settled = 0;
      for (const run of rows) if (await settle(run, conversationId, chat)) settled += 1;
      return settled;
    },

    async sweep(now = new Date()) {
      const rows = await db
        .select(runningColumns)
        .from(routineRuns)
        .where(eq(routineRuns.status, "running"));
      let settled = 0;
      for (const run of rows) {
        if (run.conversationId === null) {
          const age = now.getTime() - (run.startedAt?.getTime() ?? 0);
          if (age < SAY_STALE_MS) continue;
          if (await settleRun(run.id, "failed", { error: INTERRUPTED })) settled += 1;
          continue;
        }
        const conversationId = Number(run.conversationId);
        if (rt.isBusy(conversationId)) continue;
        if (await settle(run, conversationId, () => rt.readChat(conversationId))) {
          settled += 1;
          continue;
        }
        if (await settleRun(run.id, "failed", { error: INTERRUPTED })) settled += 1;
      }
      return settled;
    },
  };
}
