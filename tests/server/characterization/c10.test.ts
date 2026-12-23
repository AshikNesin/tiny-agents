import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { eq } from "drizzle-orm";
import { notificationService } from "@groot/core/notification/notification.service";
import { db, routineRuns, routines } from "../../../apps/web/src/server/db";
import {
  insertRun,
  runRequestId,
} from "../../../apps/web/src/core-plugins/routines/server/routines.runs";
import * as routinesService from "../../../apps/web/src/core-plugins/routines/server/routines.service";
import {
  onBotChatEvent,
  type BotChatEvent,
} from "../../../apps/web/src/server/api/bots/bots.events";
import { installFakeRuntime, resetAppTables, seedBot } from "../fixtures";

async function seedRoutine(botId: string) {
  const [routine] = await db
    .insert(routines)
    .values({
      botId,
      name: "digest",
      prompt: "Do the thing.",
      schedule: { kind: "cron", expr: "0 9 * * 1-5" },
      enabled: false,
    })
    .returning();
  return routine!;
}

const runRow = (id: string) => db.query.routineRuns.findFirst({ where: eq(routineRuns.id, id) });

let stops: Array<() => void> = [];

beforeEach(async () => {
  installFakeRuntime();
  await resetAppTables();
});

afterEach(async () => {
  for (const stop of stops) stop();
  stops = [];
  vi.restoreAllMocks();
  await resetAppTables();
});

describe("C10: routine run writes outside the machine's guarded moves", () => {
  it("keeps a settled run settled when the same slot is started again", async () => {
    const bot = await seedBot({ name: "Bot", conversationId: "9701" });
    const routine = await seedRoutine(bot.id);
    const slot = {
      routineId: routine.id,
      scheduledFor: new Date(Date.now() - 60_000),
      trigger: "schedule" as const,
    };
    const failedAt = new Date(Date.now() - 30_000);

    const failed = insertRun(slot, "failed", { error: "model gone" }, failedAt);
    expect(failed).toBeDefined();
    expect(insertRun(slot, "running", {}, new Date())).toBeUndefined();

    const row = await runRow(failed!.id);
    expect(row).toMatchObject({
      status: "failed",
      error: "model gone",
      requestId: runRequestId(routine.id, slot.scheduledFor),
    });
    expect(row?.finishedAt?.getTime()).toBe(failedAt.getTime());
    expect(await db.$count(routineRuns)).toBe(1);
  });

  it("cancels running runs on a move to another bot without a push or a chat event", async () => {
    const notify = vi.spyOn(notificationService, "notify").mockImplementation(() => undefined);
    const from = await seedBot({ name: "From", conversationId: "9702" });
    const to = await seedBot({ name: "To", conversationId: "9703" });
    const routine = await seedRoutine(from.id);
    const [run] = await db
      .insert(routineRuns)
      .values({
        routineId: routine.id,
        scheduledFor: new Date(Date.now() - 60_000),
        status: "running",
        trigger: "schedule",
        requestId: "c10-run",
        conversationId: "9704",
      })
      .returning();
    const events: Array<[string, BotChatEvent]> = [];
    for (const botId of [from.id, to.id]) {
      stops.push(onBotChatEvent(botId, (event) => events.push([botId, event])));
    }

    await routinesService.update(routine.id, { botId: to.id });

    expect(await runRow(run!.id)).toMatchObject({
      status: "cancelled",
      error: "Moved to another bot",
      finishedAt: expect.any(Date),
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(notify).not.toHaveBeenCalled();
    expect(events.filter(([, event]) => event.type === "routine-run")).toEqual([]);
  });
});
