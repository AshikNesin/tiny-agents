import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import type { Channel, UnattendedStart } from "@tiny-agents/plugin";
import { db, routineRuns, routines } from "../../../apps/web/src/server/db";
import { runNow } from "../../../apps/web/src/core-plugins/routines/server/routines.service";
import {
  setRoutinesHost,
  tickRoutines,
} from "../../../apps/web/src/core-plugins/routines/server/routines.tick";
import type { RoutinesHost } from "../../../apps/web/src/core-plugins/routines/server/routines.fire";
import { createFakeRuntime, installFakeRuntime, resetAppTables, seedBot } from "../fixtures";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

let started: UnattendedStart[];
let failStart: Error | undefined;
let host: RoutinesHost;

beforeEach(async () => {
  const runtime = installFakeRuntime(createFakeRuntime());
  started = [];
  failStart = undefined;
  const channel: Channel = {
    send: async () => ({ conversationId: 10701 }),
    post: async () => ({ conversationId: 10701 }),
    startUnattended: async (run) => {
      if (failStart) throw failStart;
      started.push(run);
      return { conversationId: 10702 };
    },
  };
  host = { channel, runtime };
  setRoutinesHost(host);
  await resetAppTables();
});

afterEach(async () => {
  setRoutinesHost(undefined);
  await resetAppTables();
});

async function seedRoutine(schedule: unknown, armed: Partial<typeof routines.$inferInsert> = {}) {
  const bot = await seedBot({ name: "Bot", conversationId: "10701" });
  const [routine] = await db
    .insert(routines)
    .values({ botId: bot.id, name: "digest", prompt: "Do the thing.", schedule, ...armed })
    .returning();
  return routine!;
}

const routineRow = (id: string) => db.query.routines.findFirst({ where: eq(routines.id, id) });
const runsOf = (id: string) => db.select().from(routineRuns).where(eq(routineRuns.routineId, id));

describe("U7: routine firing policy", () => {
  it("skips a slot 10 hours late and moves the hourly routine on from now", async () => {
    const now = new Date();
    const slot = new Date(now.getTime() - 10 * HOUR);
    const routine = await seedRoutine(
      { kind: "interval", minutes: 60 },
      { enabled: true, nextRunAt: slot },
    );

    await tickRoutines(host, now);

    const runs = await runsOf(routine.id);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ status: "skipped", scheduledFor: slot });
    expect(started).toEqual([]);
    expect((await routineRow(routine.id))?.nextRunAt?.getTime()).toBe(now.getTime() + HOUR);
  });

  it("fires a once-routine 30 days after its time and then is done", async () => {
    const at = new Date(Date.now() - 30 * DAY);
    const routine = await seedRoutine(
      { kind: "once", at: at.toISOString() },
      { enabled: true, nextRunAt: at },
    );

    await tickRoutines(host, new Date());

    expect(await runsOf(routine.id)).toEqual([
      expect.objectContaining({ status: "running", scheduledFor: at }),
    ]);
    expect(started).toHaveLength(1);
    expect(started[0]!.text).toContain("It started 30 days late.");
    expect(await routineRow(routine.id)).toMatchObject({ enabled: false, nextRunAt: null });
  });

  it("records a Run now that cannot start as failed, without pausing on the first", async () => {
    const nextRunAt = new Date(Date.now() + DAY);
    const routine = await seedRoutine(
      { kind: "cron", expr: "0 9 * * 1-5" },
      { enabled: true, nextRunAt },
    );
    failStart = new Error("gateway down");

    const { runId } = await runNow(routine.id);

    const [run] = await runsOf(routine.id);
    expect(run).toMatchObject({ id: runId, status: "failed", trigger: "manual" });
    expect(run!.error).toBe("The run could not start: gateway down");
    expect(await routineRow(routine.id)).toMatchObject({
      enabled: true,
      nextRunAt,
      blockedStreak: 1,
    });
  });
});
