import { createHash } from "node:crypto";
import { eq, isNotNull } from "drizzle-orm";
import { logger } from "@groot/core/logger";
import { registerJobHandler } from "@groot/jobs/server/worker";
import { scheduleJob } from "@groot/jobs/server/queue";
import { app } from "../../app-root";
import { botCheckins, bots, db } from "../../db";
import {
  FOLLOW_UPS_PER_CHECKIN,
  FOLLOW_UP_AFTER_MS,
  QUIET_AFTER,
  SUGGESTIONS_PER_DAY,
  checkinDue,
  latestSlot,
  parseVerdict,
  sameTitle,
  startOfLocalDay,
  type CheckinOutcome,
} from "../../../shared/checkin";
import { startsItsWork, type Autonomy } from "../../../shared/autonomy";
import { conversationRef } from "../bots/bots.conversation";
import { ownerTimeZone } from "../routines/routines.schedule";
import {
  dismissedTitles,
  listTasks,
  mayStartItself,
  recordSelfStart,
  suggestionsSince,
  type TaskRow,
} from "./tasks.service";
import { viewTasks } from "./tasks.view";
import { followUp, lookAgain, suggestTask, type TasksHost } from "./tasks.work";

const CHECKIN_JOB = "tasks-checkin";
const EVERY_TEN_MINUTES = "*/10 * * * *";
const JUDGE_TIMEOUT_MS = 20_000;
const SAID_KEPT = 6;
const SAID_CHARS = 300;
const RECENT_MS = 7 * 24 * 60 * 60 * 1000;
const PROMPT_CHARS = 2_000;

const SYSTEM =
  "You are a bot checking your own area for the owner, unasked. You are given your " +
  "instructions, your open tasks, what you finished lately, what the owner said to you " +
  "lately, and suggestions the owner already dismissed. Decide whether one piece of work is " +
  "worth suggesting now. Suggest only work the owner asked for or clearly needs, that is not " +
  "already an open task, and that was not dismissed. When nothing qualifies, reply with only " +
  "NOTHING. Otherwise reply with exactly two lines: `SUGGEST: <a short task title>` and " +
  "`WHY: <one sentence saying what makes it worth doing now>`.";

interface CheckinBot {
  id: string;
  name: string;
  systemPrompt: string;
  modelId: string | null;
  conversationId: string;
  autonomy: Exclude<Autonomy, "ask">;
}

interface Gathered {
  open: { title: string; state: string; waitingFor: string | null }[];
  finished: string[];
  dismissed: string[];
  said: string[];
}

async function gather(host: TasksHost, bot: CheckinBot, now: Date): Promise<Gathered> {
  const rows = (await listTasks()).filter((row) => row.botId === bot.id);
  const views = await viewTasks(rows, host.runtime);
  const chat = await host.runtime.readChat(conversationRef(bot.conversationId));
  return {
    open: views
      .filter((task) => task.state !== "done")
      .map((task) => ({ title: task.title, state: task.state, waitingFor: task.waitingFor })),
    finished: views
      .filter(
        (task) =>
          task.completedAt !== null && now.getTime() - task.completedAt.getTime() < RECENT_MS,
      )
      .map((task) => task.title),
    dismissed: await dismissedTitles(bot.id),
    said: chat.messages
      .filter((message) => message.role === "user" && !message.peer && message.text.trim())
      .slice(-SAID_KEPT)
      .map((message) => message.text.trim().slice(0, SAID_CHARS)),
  };
}

function digestOf(gathered: Gathered): string {
  return createHash("sha256").update(JSON.stringify(gathered)).digest("hex");
}

const list = (lines: string[]) =>
  lines.length ? lines.map((line) => `- ${line}`).join("\n") : "- none";

function judgePrompt(bot: CheckinBot, gathered: Gathered): string {
  return [
    `Your name: ${bot.name}`,
    `Your instructions:\n${bot.systemPrompt.trim().slice(0, PROMPT_CHARS) || "none"}`,
    `Open tasks:\n${list(
      gathered.open.map(
        (task) =>
          `${task.title} (${task.state}${task.waitingFor ? `, waiting on ${task.waitingFor}` : ""})`,
      ),
    )}`,
    `Finished in the last week:\n${list(gathered.finished)}`,
    `What the owner said to you lately:\n${list(gathered.said)}`,
    `Dismissed suggestions:\n${list(gathered.dismissed)}`,
  ].join("\n\n");
}

async function record(
  botId: string,
  digest: string,
  outcome: CheckinOutcome,
  quiet: number,
  now: Date,
) {
  await db
    .insert(botCheckins)
    .values({ botId, digest, outcome, quiet, checkedAt: now })
    .onConflictDoUpdate({
      target: botCheckins.botId,
      set: { digest, outcome, quiet, checkedAt: now },
    });
}

function quietAfter(outcome: CheckinOutcome, before: number): number {
  if (outcome === "nothing") return before + 1;
  return outcome === "suggested" ? 0 : before;
}

async function followThrough(
  host: TasksHost,
  bot: Pick<CheckinBot, "id">,
  now: Date,
  dayStart: Date,
): Promise<number> {
  const rows = (await listTasks()).filter((row) => row.botId === bot.id && row.origin !== "watch");
  const views = await viewTasks(rows, host.runtime);
  const stale = (row: TaskRow) =>
    now.getTime() - (row.followedUpAt ?? row.updatedAt).getTime() >= FOLLOW_UP_AFTER_MS;
  const due = rows
    .filter((row, index) => views[index]?.state === "waiting" && stale(row))
    .slice(0, FOLLOW_UPS_PER_CHECKIN);
  let done = 0;
  for (const row of due) {
    if (!(await mayStartItself(dayStart))) break;
    await followUp(host, row.id, now);
    await recordSelfStart(bot.id, "follow_up", now);
    done += 1;
  }
  return done;
}

export interface CheckinResult {
  outcome: CheckinOutcome | "not_due";
  followedUp: number;
}

export async function checkIn(
  host: TasksHost,
  bot: CheckinBot,
  now: Date,
  timeZone: string = ownerTimeZone(),
): Promise<CheckinResult> {
  const last = await db.query.botCheckins.findFirst({ where: eq(botCheckins.botId, bot.id) });
  if (!checkinDue(now, last?.checkedAt ?? null, timeZone)) {
    return { outcome: "not_due", followedUp: 0 };
  }
  const dayStart = startOfLocalDay(now, timeZone);
  const followedUp = await followThrough(host, bot, now, dayStart);
  const gathered = await gather(host, bot, now);
  const digest = digestOf(gathered);
  const done = async (outcome: CheckinOutcome, kept = digest): Promise<CheckinResult> => {
    await record(bot.id, kept, outcome, quietAfter(outcome, last?.quiet ?? 0), now);
    return { outcome, followedUp };
  };
  if (last?.digest === digest) return done("unchanged");
  const unseen = last?.digest ?? "";
  if (last && last.quiet >= QUIET_AFTER && last.checkedAt >= dayStart) {
    return done("backed_off", unseen);
  }
  if ((await suggestionsSince(dayStart)) >= SUGGESTIONS_PER_DAY) {
    return done("over_budget", unseen);
  }
  const reply = await host.sideCaller?.complete({
    role: "chat_title",
    system: SYSTEM,
    user: judgePrompt(bot, gathered),
    timeoutMs: JUDGE_TIMEOUT_MS,
    label: "bot check-in",
    ...(bot.modelId ? { botModelId: bot.modelId } : {}),
  });
  if (reply === undefined) return done("no_model", unseen);
  const verdict = parseVerdict(reply);
  if (verdict.kind === "nothing") return done("nothing");
  const known = [...gathered.open.map((task) => task.title), ...gathered.dismissed];
  if (known.some((title) => sameTitle(title, verdict.title))) return done("repeat");
  const start = startsItsWork(bot.autonomy) && (await mayStartItself(dayStart));
  await suggestTask(host, { botId: bot.id, title: verdict.title, why: verdict.why, start });
  if (start) await recordSelfStart(bot.id, "suggestion", now);
  return done("suggested", digestOf(await gather(host, bot, now)));
}

export async function tickWatches(
  host: TasksHost,
  now: Date = new Date(),
  timeZone: string = ownerTimeZone(),
): Promise<number> {
  const rows = (await listTasks()).filter(
    (row) => row.origin === "watch" && row.botId !== null && row.conversationId !== null,
  );
  const views = await viewTasks(rows, host.runtime);
  const dayStart = startOfLocalDay(now, timeZone);
  let looked = 0;
  for (const [index, row] of rows.entries()) {
    if (views[index]?.state !== "waiting" || row.botId === null) continue;
    if (!checkinDue(now, row.followedUpAt ?? row.createdAt, timeZone)) continue;
    if (!(await mayStartItself(dayStart))) break;
    try {
      await lookAgain(host, row.id, now);
      await recordSelfStart(row.botId, "look", now);
      looked += 1;
    } catch (error) {
      logger.warn({ error, taskId: row.id }, "A watch could not look again");
    }
  }
  return looked;
}

export async function tickCheckins(
  host: TasksHost,
  now: Date = new Date(),
  timeZone: string = ownerTimeZone(),
): Promise<void> {
  const rows = await db
    .select({
      id: bots.id,
      name: bots.name,
      systemPrompt: bots.systemPrompt,
      modelId: bots.modelId,
      conversationId: bots.conversationId,
      autonomy: bots.autonomy,
      home: bots.home,
    })
    .from(bots)
    .where(isNotNull(bots.modelId));
  for (const row of rows) {
    try {
      if (row.home || row.autonomy === "ask") {
        if (latestSlot(now, timeZone) !== null) {
          await followThrough(host, row, now, startOfLocalDay(now, timeZone));
        }
        continue;
      }
      await checkIn(host, { ...row, autonomy: row.autonomy }, now, timeZone);
    } catch (error) {
      logger.warn({ error, botId: row.id }, "A bot's check-in failed");
    }
  }
}

export function registerCheckinJobs(): void {
  registerJobHandler(CHECKIN_JOB, async () => {
    const host = app().tasksHost;
    if (!host) return;
    await tickCheckins(host);
    await tickWatches(host);
  });
}

export function scheduleCheckins(): Promise<unknown> {
  return scheduleJob(CHECKIN_JOB, null, EVERY_TEN_MINUTES);
}
