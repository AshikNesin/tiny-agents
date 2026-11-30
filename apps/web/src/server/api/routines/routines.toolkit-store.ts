import { eq } from "drizzle-orm";
import type {
  RoutineRecord,
  RoutineSchedule,
  RoutineStore,
  RoutineUpdateInput,
} from "@tiny-agents/agent";
import { HttpError } from "@groot/core/errors";
import { db, routines } from "../../db";
import {
  conversationOwner,
  ownerTurnOf,
  type ChatReader,
  type OwnerTurn,
} from "../bots/bots.owner";
import { getAgentRuntime } from "../bots/bots.runtime";
import { describeSchedule, formatIst, parseSchedule, scheduleSchema } from "./routines.schedule";
import * as service from "./routines.service";

const FIRE_TIMES = 3;

export const RECURSION_MSG =
  "This turn is routine-fired: a scheduled routine run cannot create or manage routines. " +
  "Finish the routine's own work instead.";

const SHARED_MSG =
  "Routines are the owner's: they can't be created or managed from a chat shared with guests. " +
  "Ask the owner to do it from one of their own chats. Nothing was changed.";

const UNATTENDED_MSG =
  "Routines can only be managed in the owner's own turns, not in a routine run or another " +
  "bot's message. Nothing was changed.";

const NO_BOT_MSG = "No bot owns this conversation.";

function toRecord(routine: Awaited<ReturnType<typeof service.get>>): RoutineRecord {
  const schedule = parseSchedule(routine.schedule);
  return {
    id: routine.id,
    name: routine.name,
    prompt: routine.prompt,
    schedule,
    enabled: routine.enabled,
    sentence: describeSchedule(schedule),
    nextFireTimes: routine.enabled
      ? service.previewFireTimes(schedule, new Date(), FIRE_TIMES).map(formatIst)
      : [],
    nextRunAt: routine.nextRunAt?.toISOString() ?? null,
  };
}

function reasonOf(error: unknown): string {
  if (error instanceof HttpError) return error.message;
  throw error;
}

function checkedSchedule(schedule: RoutineSchedule): RoutineSchedule {
  const result = scheduleSchema.safeParse(schedule);
  if (result.success) return result.data;
  const notes = result.error.issues.map(
    (issue) => `${issue.path.join(".") || "schedule"}: ${issue.message}`,
  );
  throw new Error(`Invalid schedule. ${notes.join(" ")}`);
}

function refusalOf(turn: OwnerTurn): string {
  if (turn.status === "disabled") return NO_BOT_MSG;
  if (turn.status === "shared") return SHARED_MSG;
  if (turn.owner.kind === "routine") return RECURSION_MSG;
  return UNATTENDED_MSG;
}

function ownerTurnOfBot(
  conversationId: number,
  runtime: () => ChatReader,
): Promise<Exclude<OwnerTurn, { status: "disabled" }>> {
  return ownerTurnOf(conversationId, runtime).then((turn) => {
    if (turn.status === "disabled") throw new Error(NO_BOT_MSG);
    return turn;
  });
}

async function botIdOfRoutine(id: string): Promise<string | undefined> {
  const row = await db.query.routines.findFirst({
    where: eq(routines.id, id),
    columns: { botId: true },
  });
  return row?.botId;
}

export function createRoutineStore(
  runtime: () => ChatReader = () => getAgentRuntime(),
): RoutineStore {
  const ownBot = (conversationId: number) =>
    ownerTurnOfBot(conversationId, runtime).then((turn) => {
      if (turn.status !== "owner") throw new Error(refusalOf(turn));
      return turn.owner.bot.id;
    });

  return {
    async create(conversationId, input) {
      const botId = await ownBot(conversationId);
      const existing = input.idempotencyKey
        ? await db.query.routines.findFirst({
            where: eq(routines.sourceKey, input.idempotencyKey),
            columns: { id: true },
          })
        : undefined;
      if (existing) return toRecord(await service.get(existing.id));
      const schedule = checkedSchedule(input.schedule);
      try {
        const routine = await service.create({
          botId,
          name: input.name,
          prompt: input.prompt,
          schedule,
          enabled: true,
          ...(input.idempotencyKey ? { sourceKey: input.idempotencyKey } : {}),
        });
        return toRecord(routine);
      } catch (error) {
        throw new Error(reasonOf(error), { cause: error });
      }
    },

    async list(conversationId) {
      const botId = await ownBot(conversationId);
      return (await service.list()).filter((routine) => routine.botId === botId).map(toRecord);
    },

    async update(conversationId: number, id: string, raw: RoutineUpdateInput) {
      const botId = await ownBot(conversationId);
      if ((await botIdOfRoutine(id)) !== botId) return undefined;
      const input = {
        ...raw,
        ...(raw.schedule !== undefined ? { schedule: checkedSchedule(raw.schedule) } : {}),
      };
      try {
        return toRecord(await service.update(id, input));
      } catch (error) {
        if (error instanceof HttpError && error.statusCode === 404) return undefined;
        throw new Error(reasonOf(error), { cause: error });
      }
    },

    async remove(conversationId, id) {
      const botId = await ownBot(conversationId);
      if ((await botIdOfRoutine(id)) !== botId) return false;
      await service.remove(id);
      return true;
    },

    async runNow(conversationId, id) {
      const botId = await ownBot(conversationId);
      if ((await botIdOfRoutine(id)) !== botId) throw new Error(`No routine with id "${id}".`);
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
