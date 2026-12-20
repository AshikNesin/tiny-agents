import { eq, isNotNull } from "drizzle-orm";
import { createNamespaceKv } from "@groot/core/kv";
import { logger } from "@groot/core/logger";
import { registerJobHandler } from "@groot/jobs/server/worker";
import { scheduleJob } from "@groot/jobs/server/queue";
import type { ChatMessage } from "@tiny-agents/agent";
import { app } from "../../app-root";
import { botCheckins, bots, db } from "../../db";
import {
  FOLLOW_UPS_PER_CHECKIN,
  FOLLOW_UP_AFTER_MS,
  HANDLED_REASON,
  SETTLED_AFTER_MS,
  SUGGESTIONS_PER_DAY,
  checkinDue,
  exchangeAfter,
  latestSlot,
  parseVerdict,
  sameTitle,
  startOfLocalDay,
  type CheckinOutcome,
  type ExchangeLine,
} from "../../../shared/checkin";
import { startsItsWork, type Autonomy } from "../../../shared/autonomy";
import { briefOf } from "../../../shared/brief";
import { conversationRef } from "../bots/bots.conversation";
import { notifyMorningBrief } from "../notifications/notifications.wiring";
import { ownerTimeZone } from "../routines/routines.schedule";
import {
  dismissTask,
  dismissedSuggestions,
  expireSuggestions,
  listTasks,
  mayStartItself,
  offerSnoozedAgain,
  recordSelfStart,
  suggestionsSince,
  type TaskRow,
} from "./tasks.service";
import { viewTasks } from "./tasks.view";
import { followUp, lookAgain, suggestTask, type TasksHost } from "./tasks.work";

const CHECKIN_JOB = "tasks-checkin";
const EVERY_TEN_MINUTES = "*/10 * * * *";
const JUDGE_TIMEOUT_MS = 20_000;
const LINE_CHARS = 400;
const QUOTE_CHARS = 200;
const TOOLS_NAMED = 5;
const RECENT_MS = 7 * 24 * 60 * 60 * 1000;
const PROMPT_CHARS = 2_000;

const SYSTEM =
  "You are a bot reading the new part of your own chat with the owner, after it went quiet, " +
  "to find work that was left undone. You are given your instructions, your open suggestions " +
  "(numbered S1, S2, ...), your other tasks, suggestions the owner dismissed, and the new chat " +
  "as numbered lines. Reply in this order. First, if the new chat shows that an open " +
  "suggestion was done, answered or is no longer wanted, name each such one on a single line: " +
  "`HANDLED: S1, S3`. Then decide whether one owner line asks for, or clearly needs, work " +
  "that is still undone. Work you already answered or carried out in the chat is done: never " +
  "suggest it. Never suggest what is already an open suggestion or task, what was finished, " +
  "or anything like a dismissed suggestion. Never suggest work from your instructions alone: " +
  "a suggestion must come from an owner line. If one qualifies, add exactly three lines: " +
  "`SUGGEST: <a short task title>`, `WHY: <one sentence saying what is still undone>` and " +
  "`FROM: <the number of the owner line it comes from>`. If none qualifies, add the single " +
  "line NOTHING.";

interface CheckinBot {
  id: string;
  name: string;
  systemPrompt: string;
  modelId: string | null;
  conversationId: string;
  autonomy: Exclude<Autonomy, "ask">;
}

const clip = (text: string, chars: number) =>
  text.length > chars ? `${text.slice(0, chars - 1).trimEnd()}…` : text;

function lineOf(message: ChatMessage): ExchangeLine | undefined {
  if (message.quiet || message.peer) return undefined;
  const text = message.text.trim();
  if (message.role === "user") {
    return text ? { id: message.id, who: "owner", text, at: message.createdAt } : undefined;
  }
  if (message.role !== "assistant" || message.status === "streaming") return undefined;
  const tools = [...new Set((message.toolCalls ?? []).map((call) => call.name))];
  const used = tools.length ? ` [tools used: ${tools.slice(0, TOOLS_NAMED).join(", ")}]` : "";
  const said = message.status === "error" ? "(the reply failed)" : text;
  return said || used
    ? { id: message.id, who: "bot", text: `${said}${used}`.trim(), at: message.createdAt }
    : undefined;
}

interface Known {
  suggestions: { id: string; title: string }[];
  open: { title: string; state: string }[];
  finished: string[];
  dismissed: { title: string; reason: string | null }[];
}

async function knownWork(host: TasksHost, bot: CheckinBot, now: Date): Promise<Known> {
  const rows = (await listTasks()).filter((row) => row.botId === bot.id);
  const views = await viewTasks(rows, host.runtime);
  return {
    suggestions: views
      .filter((task) => task.state === "suggested")
      .map((task) => ({ id: task.id, title: task.title })),
    open: views
      .filter((task) => task.state !== "done" && task.state !== "suggested")
      .map((task) => ({ title: task.title, state: task.state })),
    finished: views
      .filter(
        (task) =>
          task.completedAt !== null && now.getTime() - task.completedAt.getTime() < RECENT_MS,
      )
      .map((task) => task.title),
    dismissed: await dismissedSuggestions(bot.id),
  };
}

const list = (lines: string[]) =>
  lines.length ? lines.map((line) => `- ${line}`).join("\n") : "- none";

function judgePrompt(bot: CheckinBot, known: Known, lines: readonly ExchangeLine[]): string {
  return [
    `Your name: ${bot.name}`,
    `Your instructions:\n${bot.systemPrompt.trim().slice(0, PROMPT_CHARS) || "none"}`,
    `Open suggestions:\n${list(known.suggestions.map((task, index) => `S${index + 1}: ${task.title}`))}`,
    `Your other open tasks:\n${list(known.open.map((task) => `${task.title} (${task.state})`))}`,
    `Finished in the last week:\n${list(known.finished)}`,
    `Dismissed suggestions:\n${list(
      known.dismissed.map((item) =>
        item.reason ? `${item.title} (dismissed: ${item.reason})` : item.title,
      ),
    )}`,
    `The new chat:\n${lines
      .map(
        (line, index) =>
          `${index + 1}. ${line.who === "owner" ? "Owner" : "You"}: ${clip(line.text, LINE_CHARS)}`,
      )
      .join("\n")}`,
  ].join("\n\n");
}

async function record(botId: string, seenAt: number, outcome: CheckinOutcome, now: Date) {
  await db
    .insert(botCheckins)
    .values({ botId, seenAt, outcome, checkedAt: now })
    .onConflictDoUpdate({
      target: botCheckins.botId,
      set: { seenAt, outcome, checkedAt: now },
    });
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
  const seenAt = last?.seenAt ?? 0;
  const done = async (outcome: CheckinOutcome, seen = seenAt): Promise<CheckinResult> => {
    await record(bot.id, seen, outcome, now);
    return { outcome, followedUp };
  };

  const chat = await host.runtime.readChat(conversationRef(bot.conversationId));
  const { lines, through } = exchangeAfter(
    chat.messages.flatMap((message) => lineOf(message) ?? []),
    seenAt,
  );
  if (!lines.some((line) => line.who === "owner")) return done("nothing_new", through);
  if (chat.busy || now.getTime() - through < SETTLED_AFTER_MS) {
    return { outcome: "unsettled", followedUp };
  }
  if ((await suggestionsSince(dayStart)) >= SUGGESTIONS_PER_DAY) return done("over_budget");

  const known = await knownWork(host, bot, now);
  const reply = await host.sideCaller?.complete({
    role: "chat_title",
    system: SYSTEM,
    user: judgePrompt(bot, known, lines),
    timeoutMs: JUDGE_TIMEOUT_MS,
    label: "bot check-in",
    ...(bot.modelId ? { botModelId: bot.modelId } : {}),
  });
  if (reply === undefined) return done("no_model");
  const verdict = parseVerdict(reply);
  for (const number of new Set(verdict.handled)) {
    const handled = known.suggestions[number - 1];
    if (handled) await dismissTask(handled.id, HANDLED_REASON, now);
  }
  if (!verdict.suggest) return done("nothing", through);
  const source = lines[verdict.suggest.from - 1];
  if (source?.who !== "owner") return done("ungrounded", through);
  const { title, why } = verdict.suggest;
  const taken = [
    ...known.suggestions.map((task) => task.title),
    ...known.open.map((task) => task.title),
    ...known.dismissed.map((item) => item.title),
  ];
  if (taken.some((other) => sameTitle(other, title))) return done("repeat", through);
  const start = startsItsWork(bot.autonomy) && (await mayStartItself(dayStart));
  await suggestTask(host, {
    botId: bot.id,
    title,
    description: `${why}\n\nFrom your chat: "${clip(source.text, QUOTE_CHARS)}"`.trim(),
    sourceKey: `suggestion:${bot.id}:${source.id}`,
    start,
  });
  if (start) await recordSelfStart(bot.id, "suggestion", now);
  return done("suggested", through);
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
    })
    .from(bots)
    .where(isNotNull(bots.modelId));
  await offerSnoozedAgain(now);
  await expireSuggestions(now);
  for (const row of rows) {
    try {
      if (row.autonomy === "ask") {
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

const briefs = () => createNamespaceKv("TASKS");
const BRIEF_DAY = "briefDay";

export async function tickMorning(
  host: TasksHost,
  now: Date = new Date(),
  timeZone: string = ownerTimeZone(),
  notify: (text: string, day: string) => void = notifyMorningBrief,
): Promise<string | undefined> {
  if (latestSlot(now, timeZone) === null) return undefined;
  const dayStart = startOfLocalDay(now, timeZone);
  const day = dayStart.toISOString();
  if ((await briefs().get<string>(BRIEF_DAY)) === day) return undefined;
  await briefs().set(BRIEF_DAY, day);
  const text = briefOf(await viewTasks(await listTasks(), host.runtime), now.getTime());
  if (text) notify(text, day);
  return text;
}

export function registerCheckinJobs(): void {
  registerJobHandler(CHECKIN_JOB, async () => {
    const host = app().tasksHost;
    if (!host) return;
    await tickMorning(host);
    await tickCheckins(host);
    await tickWatches(host);
  });
}

export function scheduleCheckins(): Promise<unknown> {
  return scheduleJob(CHECKIN_JOB, null, EVERY_TEN_MINUTES);
}
