import { and, desc, eq } from "drizzle-orm";
import type {
  ToolInfo,
  RoutineRecord,
  RoutineScheduleInput,
  RoutineStore,
  RoutineUpdateInput,
} from "@tiny-agents/agent";
import { HttpError } from "@groot/core/errors";
import { db, routineRuns, routines } from "../../../server/db";
import type { RoutineData } from "../contract";
import { conversationOwner } from "../../../server/api/bots/bots.owner";
import { getAgentRuntime } from "../../../server/api/bots/bots.runtime";
import { parseSchedule, scheduleSchema, timeZoneOf, tzSchema } from "./routines.schedule";
import * as service from "./routines.service";
import { atFromLocalInput } from "../schedule";
import { formatIn } from "../../../shared/time-zone";

const FIRE_TIMES = 3;

const NO_BOT_MSG = "No bot owns this conversation.";

async function testOutcome(routineId: string): Promise<RoutineRecord["tested"]> {
  const run = await db.query.routineRuns.findFirst({
    where: and(eq(routineRuns.routineId, routineId), eq(routineRuns.trigger, "test")),
    orderBy: desc(routineRuns.scheduledFor),
    columns: { status: true, error: true },
  });
  if (!run) return undefined;
  return {
    status: run.status === "running" ? "running now; its message lands in this chat" : run.status,
    detail: run.error,
  };
}

function toRecord(routine: RoutineData, tested?: RoutineRecord["tested"]): RoutineRecord {
  const schedule = parseSchedule(routine.schedule);
  return {
    id: routine.id,
    name: routine.name,
    prompt: routine.prompt,
    action: routine.action,
    schedule,
    timeZone: routine.timeZone,
    check: routine.check?.url ?? null,
    enabled: routine.enabled,
    sentence: routine.scheduleDescription,
    nextFireTimes: routine.enabled
      ? service
          .previewFireTimes(routine, new Date(), FIRE_TIMES)
          .map((time) => formatIn(time, routine.timeZone))
      : [],
    nextRunAt: routine.nextRunAt?.toISOString() ?? null,
    allow: routine.allowedTools,
    ...(tested ? { tested } : {}),
  };
}

function reasonOf(error: unknown): string {
  if (error instanceof HttpError) return error.message;
  throw error;
}

function checkedTz(tz: string | null | undefined): string | null | undefined {
  if (tz === undefined || tz === null) return tz;
  const result = tzSchema.safeParse(tz);
  if (!result.success)
    throw new Error(`Invalid time zone "${tz}". Use an IANA name like Europe/London.`);
  return result.data;
}

function checkedSchedule(schedule: RoutineScheduleInput, timeZone: string) {
  const resolved =
    schedule.kind === "at"
      ? { kind: "once" as const, at: atFromLocalInput(schedule.local, timeZone) }
      : schedule;
  const result = scheduleSchema.safeParse(resolved);
  if (result.success) return result.data;
  const notes = result.error.issues.map(
    (issue) => `${issue.path.join(".") || "schedule"}: ${issue.message}`,
  );
  throw new Error(`Invalid schedule. ${notes.join(" ")}`);
}

function checkedAllow(
  names: readonly string[],
  tools: readonly ToolInfo[] = getAgentRuntime()
    .listCapabilities()
    .flatMap((capability) => capability.tools),
): string[] {
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  const problems: string[] = [];
  for (const name of names) {
    const tool = byName.get(name);
    if (!tool) problems.push(`There is no tool named "${name}".`);
    else if (tool.askOnly) problems.push(`${name} always asks, so a routine can't use it.`);
    else if (tool.chatOnly) problems.push(`${name} works only in a chat, not in a routine run.`);
    else if (tool.vault) {
      problems.push(
        `${name} fills a vault item, so leave it out of allow: a routine can already fill any vault item with Use in schedules turned on in the Vault.`,
      );
    }
  }
  if (problems.length > 0) throw new Error(problems.join(" "));
  return [...new Set(names)].sort();
}

async function ownBot(conversationId: number): Promise<string> {
  const owner = await conversationOwner(conversationId);
  if (!owner) throw new Error(NO_BOT_MSG);
  return owner.bot.id;
}

async function routineRow(id: string) {
  return db.query.routines.findFirst({
    where: eq(routines.id, id),
    columns: { botId: true, tz: true },
  });
}

export function createRoutineStore(): RoutineStore {
  return {
    async create(conversationId, input) {
      const botId = await ownBot(conversationId);
      const existing = input.idempotencyKey
        ? await db.query.routines.findFirst({
            where: eq(routines.sourceKey, input.idempotencyKey),
            columns: { id: true },
          })
        : undefined;
      if (existing) {
        return toRecord(await service.get(existing.id), await testOutcome(existing.id));
      }
      try {
        const tz = checkedTz(input.tz) ?? null;
        const schedule = checkedSchedule(input.schedule, timeZoneOf({ tz }));
        const routine = await service.create({
          botId,
          name: input.name,
          prompt: input.prompt,
          action: input.action,
          schedule,
          tz,
          check: input.check ? { url: input.check } : null,
          ends: input.ends ?? null,
          ...(input.allow ? { allowedTools: checkedAllow(input.allow) } : {}),
          enabled: true,
          test: true,
          ...(input.idempotencyKey ? { sourceKey: input.idempotencyKey } : {}),
        });
        return toRecord(routine, await testOutcome(routine.id));
      } catch (error) {
        throw new Error(reasonOf(error), { cause: error });
      }
    },

    async list(conversationId) {
      const botId = await ownBot(conversationId);
      return (await service.list())
        .filter((routine) => routine.botId === botId)
        .map((r) => toRecord(r));
    },

    async update(conversationId: number, id: string, raw: RoutineUpdateInput) {
      const botId = await ownBot(conversationId);
      const row = await routineRow(id);
      if (row?.botId !== botId) return undefined;
      try {
        const tz = checkedTz(raw.tz);
        const timeZone = timeZoneOf({ tz: tz === undefined ? row.tz : tz });
        const { schedule, check, allow, ...rest } = raw;
        return toRecord(
          await service.update(id, {
            ...rest,
            ...(tz !== undefined ? { tz } : {}),
            ...(schedule !== undefined ? { schedule: checkedSchedule(schedule, timeZone) } : {}),
            ...(check !== undefined ? { check: check === null ? null : { url: check } } : {}),
            ...(allow !== undefined ? { allowedTools: checkedAllow(allow) } : {}),
          }),
        );
      } catch (error) {
        if (error instanceof HttpError && error.statusCode === 404) return undefined;
        throw new Error(reasonOf(error), { cause: error });
      }
    },

    async remove(conversationId, id) {
      const botId = await ownBot(conversationId);
      if ((await routineRow(id))?.botId !== botId) return false;
      await service.remove(id);
      return true;
    },

    async runNow(conversationId, id) {
      const botId = await ownBot(conversationId);
      if ((await routineRow(id))?.botId !== botId) throw new Error(`No routine with id "${id}".`);
      try {
        return await service.runNow(id);
      } catch (error) {
        if (error instanceof HttpError && error.statusCode === 404)
          throw new Error(`No routine with id "${id}".`, { cause: error });
        throw new Error(reasonOf(error), { cause: error });
      }
    },

    async saveProgress(conversationId, text) {
      const owner = await conversationOwner(conversationId);
      if (owner?.kind !== "routine") return false;
      await service.setProgress(owner.routineId, text);
      return true;
    },
  };
}
