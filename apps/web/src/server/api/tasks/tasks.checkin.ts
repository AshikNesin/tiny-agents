import { createHash } from "node:crypto";
import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import { createNamespaceKv } from "@groot/core/kv";
import { logger } from "@groot/core/logger";
import { registerJobHandler } from "@groot/jobs/server/worker";
import { scheduleJob } from "@groot/jobs/server/queue";
import { app } from "../../app-root";
import { botCheckins, bots, codeProjects, codePullRequests, codeReviews, db } from "../../db";
import {
  FOLLOW_UPS_PER_CHECKIN,
  FOLLOW_UP_AFTER_MS,
  HELD_MAX,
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
import { briefOf } from "../../../shared/brief";
import { autofixLabels } from "../../../shared/machines/autofix";
import { conversationRef } from "../bots/bots.conversation";
import { notifyMorningBrief } from "../notifications/notifications.wiring";
import { ownerTimeZone } from "../routines/routines.schedule";
import {
  dismissedSuggestions,
  heldSuggestions,
  listTasks,
  mayStartItself,
  recordSelfStart,
  releaseHeld,
  suggestionsSince,
  type TaskRow,
} from "./tasks.service";
import { viewTasks } from "./tasks.view";
import {
  announceTasksChanged,
  followUp,
  lookAgain,
  suggestTask,
  type TasksHost,
} from "./tasks.work";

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
  "lately, suggestions the owner already dismissed, and the state of your repository if " +
  "you have one. Decide whether one piece of work is " +
  "worth suggesting now. Suggest only work the owner asked for or clearly needs, that is not " +
  "already an open task, and that was not dismissed. A dismissed suggestion may carry the " +
  "owner's reason; do not suggest anything like it again. When nothing qualifies, reply with " +
  "only NOTHING. Otherwise reply with exactly three lines: `SUGGEST: <a short task title>`, " +
  "`WHY: <one sentence saying what makes it worth doing now>` and " +
  "`URGENCY: <high, normal or low>`.";

interface CheckinBot {
  id: string;
  name: string;
  systemPrompt: string;
  modelId: string | null;
  conversationId: string;
  autonomy: Exclude<Autonomy, "ask">;
  projectId?: string | null;
}

interface Gathered {
  open: { title: string; state: string; waitingFor: string | null }[];
  finished: string[];
  dismissed: string[];
  said: string[];
  repository: string | null;
  sources: string[];
}

const SOURCES_KEPT = 20;

async function repositorySources(
  projectId: string | null | undefined,
): Promise<{ repository: string | null; sources: string[] }> {
  if (!projectId) return { repository: null, sources: [] };
  const project = await db.query.codeProjects.findFirst({
    where: eq(codeProjects.id, projectId),
    columns: { repoOwner: true, repoName: true },
  });
  if (!project) return { repository: null, sources: [] };
  const pulls = await db
    .select({
      number: codePullRequests.number,
      title: codePullRequests.title,
      draft: codePullRequests.draft,
      loopStatus: codePullRequests.loopStatus,
      loopReason: codePullRequests.loopReason,
    })
    .from(codePullRequests)
    .where(and(eq(codePullRequests.projectId, projectId), eq(codePullRequests.state, "open")))
    .orderBy(asc(codePullRequests.number));
  const reviews = await db
    .select({
      number: codeReviews.number,
      title: codeReviews.title,
      author: codeReviews.author,
      headSha: codeReviews.headSha,
      reviewedSha: codeReviews.reviewedSha,
    })
    .from(codeReviews)
    .where(and(eq(codeReviews.projectId, projectId), isNull(codeReviews.archivedAt)))
    .orderBy(asc(codeReviews.number));
  const sources = [
    ...pulls.map((pull) => {
      const loop =
        pull.loopStatus === "off"
          ? ""
          : `, auto-fix: ${autofixLabels[pull.loopStatus].label}${pull.loopReason ? `, ${pull.loopReason}` : ""}`;
      return `Your pull request #${pull.number} ${pull.title} (${pull.draft ? "draft" : "ready"}${loop})`;
    }),
    ...reviews.map(
      (review) =>
        `Pull request #${review.number} ${review.title} by ${review.author} ` +
        `(${review.reviewedSha === review.headSha ? "reviewed" : "waiting for a review"})`,
    ),
  ];
  return {
    repository: `${project.repoOwner}/${project.repoName}`,
    sources: sources.slice(0, SOURCES_KEPT).map((line) => line.slice(0, SAID_CHARS)),
  };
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
    dismissed: (await dismissedSuggestions(bot.id, now)).map((item) =>
      item.reason ? `${item.title} (dismissed: ${item.reason})` : item.title,
    ),
    ...(await repositorySources(bot.projectId)),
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
    ...(gathered.repository
      ? [`Your repository, ${gathered.repository}, now:\n${list(gathered.sources)}`]
      : []),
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
  const overBudget = (await suggestionsSince(dayStart)) >= SUGGESTIONS_PER_DAY;
  const held = await heldSuggestions();
  if (overBudget && held.length >= HELD_MAX) return done("over_budget", unseen);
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
  const known = [
    ...gathered.open.map((task) => task.title),
    ...(await dismissedSuggestions(bot.id, now)).map((item) => item.title),
    ...held.map((item) => item.title),
  ];
  if (known.some((title) => sameTitle(title, verdict.title))) return done("repeat");
  if (overBudget) {
    await suggestTask(host, { ...verdict, botId: bot.id, start: false, held: true });
    return done("held");
  }
  const start = startsItsWork(bot.autonomy) && (await mayStartItself(dayStart));
  await suggestTask(host, { ...verdict, botId: bot.id, start, held: false });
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
      projectId: bots.projectId,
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
  const room = SUGGESTIONS_PER_DAY - (await suggestionsSince(dayStart));
  if ((await releaseHeld(room, now)) > 0) announceTasksChanged();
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
