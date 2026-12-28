import { asc, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import type { AgentRuntime } from "@tiny-agents/agent";
import { db, routineRuns, routines } from "../../../../apps/web/src/server/db";
import * as service from "../../../../apps/web/src/core-plugins/routines/server/routines.service";
import {
  routinesHost,
  tickRoutines,
} from "../../../../apps/web/src/core-plugins/routines/server/routines.tick";
import type { CheckFetch } from "../../../../apps/web/src/core-plugins/routines/server/routines.check";
import { listTasks } from "../../../../apps/web/src/core-plugins/tasks/server/tasks.service";
import { viewTasks } from "../../../../apps/web/src/core-plugins/tasks/server/tasks.view";
import {
  closeAppRuntime,
  openAppRuntime,
  resetAppTables,
  seedBot,
  startTestSettled,
  until,
} from "../../fixtures";

let runtime: AgentRuntime;
let stopSettled: () => Promise<void>;
let asked: string[] = [];
let answer: (prompt: string) => string = () => "Here is the news.";

beforeEach(async () => {
  asked = [];
  answer = () => "Here is the news.";
  runtime = await openAppRuntime({
    reply: (text) => {
      asked.push(text);
      return answer(text);
    },
  });
  stopSettled = startTestSettled(runtime, { plugins: ["routines", "tasks"] });
  await resetAppTables();
});

afterEach(async () => {
  await stopSettled();
  await resetAppTables();
  await closeAppRuntime();
});

const SLOT = new Date("2026-12-14T03:30:00.000Z");
const ON_TIME = new Date("2026-12-14T03:30:20.000Z");

async function seedRoutine(fields: Partial<typeof routines.$inferInsert> = {}) {
  const bot = await seedBot({ name: "Helper" });
  const [routine] = await db
    .insert(routines)
    .values({
      botId: bot.id,
      name: "Digest",
      prompt: "Summarise what changed.",
      schedule: { kind: "cron", expr: "0 9 * * *" },
      tz: "Asia/Kolkata",
      nextRunAt: SLOT,
      ...fields,
    })
    .returning();
  return { bot, routine: routine! };
}

const runsOf = (routineId: string) =>
  db
    .select()
    .from(routineRuns)
    .where(eq(routineRuns.routineId, routineId))
    .orderBy(asc(routineRuns.scheduledFor));

const routineOf = (id: string) => db.query.routines.findFirst({ where: eq(routines.id, id) });

async function postedIn(bot: { conversationId: string }): Promise<string[]> {
  const chat = await runtime.readChat(Number(bot.conversationId));
  return chat.messages.filter((message) => message.posted).map((message) => message.text);
}

async function settled(routineId: string) {
  await until(async () => {
    const runs = await runsOf(routineId);
    return runs.length > 0 && runs.every((run) => run.status !== "running");
  }, "the routine run settled");
  return runsOf(routineId);
}

describe("a say routine", () => {
  it("posts its text into the bot's chat without asking the model", async () => {
    const { bot, routine } = await seedRoutine({ action: "say", prompt: "Drink some water." });

    const result = await tickRoutines(routinesHost(), ON_TIME);

    expect(result).toEqual({ fired: 1, skipped: 0 });
    expect(await postedIn(bot)).toEqual(["**Digest**\n\nDrink some water."]);
    expect(asked).toEqual([]);
    const [run] = await runsOf(routine.id);
    expect(run).toMatchObject({ status: "delivered", output: "Drink some water." });
    expect((await routineOf(routine.id))?.nextRunAt).toEqual(new Date("2026-12-15T03:30:00.000Z"));
  });

  it("fires a slot once even when the tick runs twice", async () => {
    const { bot, routine } = await seedRoutine({ action: "say", prompt: "Stretch." });

    await tickRoutines(routinesHost(), ON_TIME);
    await tickRoutines(routinesHost(), ON_TIME);

    expect(await runsOf(routine.id)).toHaveLength(1);
    expect(await postedIn(bot)).toHaveLength(1);
  });
});

describe("an ask routine", () => {
  it("runs the prompt in a fresh conversation and posts the final reply", async () => {
    const { bot, routine } = await seedRoutine();

    await tickRoutines(routinesHost(), ON_TIME);
    const [run] = await settled(routine.id);

    expect(run).toMatchObject({ status: "delivered", output: "Here is the news." });
    expect(run!.conversationId).not.toBe(bot.conversationId);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain('[Routine "Digest", ');
    expect(asked[0]).toContain("Summarise what changed.");
    expect(await postedIn(bot)).toEqual(["**Digest**\n\nHere is the news."]);
  });

  it("stays quiet when the reply is NOTHING_NEW", async () => {
    answer = () => "NOTHING_NEW";
    const { bot, routine } = await seedRoutine();

    await tickRoutines(routinesHost(), ON_TIME);
    const [run] = await settled(routine.id);

    expect(run?.status).toBe("quiet");
    expect(await postedIn(bot)).toEqual([]);
  });

  it("stays quiet when the bot writes the same answer in its own words", async () => {
    answer = () => "Nothing new.";
    const { bot, routine } = await seedRoutine();

    await tickRoutines(routinesHost(), ON_TIME);
    const [run] = await settled(routine.id);

    expect(run?.status).toBe("quiet");
    expect(await postedIn(bot)).toEqual([]);
  });

  it("lets the owner's next message see what the routine posted", async () => {
    const { bot, routine } = await seedRoutine();
    await tickRoutines(routinesHost(), ON_TIME);
    await settled(routine.id);

    answer = (text) => (text.includes("what did it say") ? "It said there was news." : "ok");
    await runtime.submit(Number(bot.conversationId), {
      requestId: "owner-1",
      text: "what did it say?",
    });
    await until(
      async () => (await runtime.readChat(Number(bot.conversationId))).busy === false,
      "the owner's turn ended",
    );

    const chat = await runtime.readChat(Number(bot.conversationId));
    expect(chat.messages.map((message) => [message.role, message.text])).toEqual([
      ["assistant", "**Digest**\n\nHere is the news."],
      ["user", "what did it say?"],
      ["assistant", "It said there was news."],
    ]);
  });
});

describe("the tick", () => {
  it("skips a slot it reaches past the grace window and moves to the next one", async () => {
    const { routine } = await seedRoutine({ action: "say", prompt: "Late." });

    await tickRoutines(routinesHost(), new Date("2026-12-14T06:30:00.000Z"));

    const [run] = await runsOf(routine.id);
    expect(run).toMatchObject({
      status: "skipped",
      error: "Skipped: it would have started 3h late.",
    });
    expect((await routineOf(routine.id))?.nextRunAt).toEqual(new Date("2026-12-15T03:30:00.000Z"));
  });

  it("skips a slot while the previous run is still working", async () => {
    const { routine } = await seedRoutine({
      schedule: { kind: "interval", minutes: 60 },
    });
    await db.insert(routineRuns).values({
      routineId: routine.id,
      scheduledFor: new Date("2026-12-14T02:30:00.000Z"),
      requestId: "routine:earlier",
      status: "running",
    });

    await tickRoutines(routinesHost(), ON_TIME);

    const runs = await runsOf(routine.id);
    expect(runs.map((run) => [run.status, run.error])).toEqual([
      ["running", null],
      ["skipped", "Skipped: the previous run was still working."],
    ]);
    expect(asked).toEqual([]);
  });

  it("reads a cron in the routine's own time zone", async () => {
    const { routine } = await seedRoutine({ action: "say", tz: "America/New_York" });

    await tickRoutines(routinesHost(), ON_TIME);

    expect((await routineOf(routine.id))?.nextRunAt).toEqual(new Date("2026-12-14T14:00:00.000Z"));
  });

  it("disables a routine once it has run the number of times it was given", async () => {
    const { routine } = await seedRoutine({ action: "say", ends: { afterRuns: 1 } });

    await tickRoutines(routinesHost(), ON_TIME);

    expect(await routineOf(routine.id)).toMatchObject({
      enabled: false,
      nextRunAt: null,
      runCount: 1,
      pausedReason: null,
    });
  });
});

describe("a routine with a check URL", () => {
  function pageServing(body: () => string): CheckFetch {
    return async () => ({ status: 200, header: () => null, text: async () => body() });
  }

  it("runs when the page changed and costs nothing while it has not", async () => {
    let page = "price: 100";
    const host = { ...routinesHost(), fetch: pageServing(() => page) };
    const { routine } = await seedRoutine({
      schedule: { kind: "interval", minutes: 5 },
      check: { url: "https://shop.example.com/item" },
    });

    await tickRoutines(host, ON_TIME);
    await settled(routine.id);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("price: 100");

    const next = (await routineOf(routine.id))!.nextRunAt!;
    await tickRoutines(host, new Date(next.getTime() + 1000));
    expect(await runsOf(routine.id)).toHaveLength(1);
    expect(asked).toHaveLength(1);

    page = "price: 80";
    const after = (await routineOf(routine.id))!.nextRunAt!;
    await tickRoutines(host, new Date(after.getTime() + 1000));
    const runs = await settled(routine.id);
    expect(runs).toHaveLength(2);
    expect(asked[1]).toContain("price: 80");
  });
});

describe("runs that go wrong", () => {
  it("pauses the routine after three in a row", async () => {
    const { routine } = await seedRoutine({
      schedule: { kind: "interval", minutes: 60 },
      model: "missing-model",
    });

    for (let hour = 0; hour < 3; hour++) {
      const row = (await routineOf(routine.id))!;
      await tickRoutines(routinesHost(), new Date(row.nextRunAt!.getTime() + 1000));
      await settled(routine.id);
    }

    const runs = await runsOf(routine.id);
    expect(runs.map((run) => run.status)).toEqual(["failed", "failed", "failed"]);
    const row = await routineOf(routine.id);
    expect(row).toMatchObject({ enabled: false, nextRunAt: null, blockedStreak: 3 });
    expect(row?.pausedReason).toMatch(/^Paused after 3 runs in a row went wrong\. Last: /);
  });

  it("lists the last run that went wrong while the streak lasts, and nothing once a run goes well", async () => {
    const { routine } = await seedRoutine({
      schedule: { kind: "interval", minutes: 60 },
      model: "missing-model",
    });
    expect((await service.get(routine.id)).lastTrouble).toBeNull();

    const row = (await routineOf(routine.id))!;
    await tickRoutines(routinesHost(), new Date(row.nextRunAt!.getTime() + 1000));
    await settled(routine.id);

    const [listed] = await service.list();
    expect(listed).toMatchObject({
      blockedStreak: 1,
      lastTrouble: { status: "failed", at: new Date("2026-11-06T06:30:00.000Z") },
    });
    expect((await service.get(routine.id)).lastTrouble).toEqual(listed!.lastTrouble);

    await db.update(routines).set({ model: null }).where(eq(routines.id, routine.id));
    const next = (await routineOf(routine.id))!;
    await tickRoutines(routinesHost(), new Date(next.nextRunAt!.getTime() + 1000));
    await until(async () => (await routineOf(routine.id))!.blockedStreak === 0, "the streak ended");

    expect((await service.get(routine.id)).lastTrouble).toBeNull();
  });

  it("asks the owner only from the second failed run in a row, and stops asking when a run goes well", async () => {
    const { bot, routine } = await seedRoutine({
      schedule: { kind: "interval", minutes: 60 },
      model: "missing-model",
    });
    const failOnce = async () => {
      const row = (await routineOf(routine.id))!;
      await tickRoutines(routinesHost(), new Date(row.nextRunAt!.getTime() + 1000));
      await settled(routine.id);
    };

    await failOnce();
    expect(await viewTasks(await listTasks(), runtime)).toEqual([]);
    await failOnce();

    const open = await viewTasks(await listTasks(), runtime);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({
      title: 'Schedule "Digest" went wrong',
      origin: "schedule",
      phase: "failed",
      ask: { kind: "fix" },
      bot: { id: bot.id, name: "Helper" },
      conversationId: null,
    });
    expect(open[0]!.trouble).toMatch(/^The run could not start: /);

    await db.update(routines).set({ model: null }).where(eq(routines.id, routine.id));
    const row = (await routineOf(routine.id))!;
    await tickRoutines(routinesHost(), new Date(row.nextRunAt!.getTime() + 1000));
    await until(async () => (await listTasks())[0]?.status === "done", "the task closed");

    const [closed] = await viewTasks(await listTasks(), runtime);
    expect(closed).toMatchObject({
      phase: "done",
      ask: null,
      trouble: null,
      result: "The routine ran fine again.",
    });
  });

  it("closes the Needs-you task when the owner deletes the routine", async () => {
    const { routine } = await seedRoutine({
      schedule: { kind: "interval", minutes: 60 },
      model: "missing-model",
    });
    for (let hour = 0; hour < 2; hour++) {
      const row = (await routineOf(routine.id))!;
      await tickRoutines(routinesHost(), new Date(row.nextRunAt!.getTime() + 1000));
      await settled(routine.id);
    }
    expect((await viewTasks(await listTasks(), runtime))[0]).toMatchObject({
      title: 'Schedule "Digest" went wrong',
      ask: { kind: "fix" },
    });

    await service.remove(routine.id);

    const [closed] = await viewTasks(await listTasks(), runtime);
    expect(closed).toMatchObject({
      title: 'Schedule "Digest" went wrong',
      phase: "done",
      trouble: null,
      result: "The schedule was deleted.",
    });
  });
});

describe("creating an ask routine with a test run", () => {
  it("keeps the routine and records the tools its test run used", async () => {
    const bot = await seedBot({ name: "Helper" });

    const routine = await service.create({
      botId: bot.id,
      name: "Digest",
      prompt: "Summarise what changed.",
      action: "ask",
      schedule: { kind: "cron", expr: "0 9 * * *" },
      enabled: true,
      test: true,
    });
    const [run] = await settled(routine.id);

    expect(run).toMatchObject({ trigger: "test", status: "delivered" });
    expect((await routineOf(routine.id))?.tools).toEqual([]);
    expect(await postedIn(bot)).toEqual(["**Digest**\n\nHere is the news."]);
  });

  it("removes the routine and says why when the test run fails", async () => {
    const bot = await seedBot({ name: "Helper" });

    await expect(
      service.create({
        botId: bot.id,
        name: "Digest",
        prompt: "Summarise what changed.",
        action: "ask",
        schedule: { kind: "cron", expr: "0 9 * * *" },
        model: "missing-model",
        enabled: true,
        test: true,
      }),
    ).rejects.toThrow(
      "The routine's test run failed, so it was not kept. The bot's chat says why.",
    );

    expect(await db.$count(routines)).toBe(0);
    const [posted] = await postedIn(bot);
    expect(posted).toMatch(
      /^\*\*Digest\*\*\n\nI tried the new routine "Digest" once and it did not work, so I did not keep it\. /,
    );
  });
});

describe("frequency limits", () => {
  it("refuses a schedule more often than hourly without a check URL", async () => {
    const bot = await seedBot({ name: "Helper" });

    await expect(
      service.create({
        botId: bot.id,
        name: "Busy",
        prompt: "Look again.",
        action: "ask",
        schedule: { kind: "interval", minutes: 15 },
        enabled: true,
        test: false,
      }),
    ).rejects.toThrow(
      "Without a check, a routine can run at most once an hour. Add a check URL so the server " +
        "skips the model when nothing changed, or run it less often.",
    );
  });
});

describe("changes while a routine's check URL is still loading", () => {
  async function loading(fields: Partial<typeof routines.$inferInsert> = {}) {
    const asking = Promise.withResolvers<void>();
    const loaded = Promise.withResolvers<void>();
    let requests = 0;
    const seeded = await seedRoutine({
      schedule: { kind: "interval", minutes: 5 },
      check: { url: "https://shop.example.com/item" },
      ...fields,
    });
    const fetch: CheckFetch = async () => {
      requests += 1;
      if (requests === 1) {
        asking.resolve();
        await loaded.promise;
      }
      return { status: 200, header: () => null, text: async () => "price: 100" };
    };
    const host = Object.assign(routinesHost(), { fetch });
    const ticking = tickRoutines(host, ON_TIME);
    await asking.promise;
    const load = async () => {
      loaded.resolve();
      await ticking;
    };
    return { ...seeded, load };
  }

  it("does not run a routine the owner paused, and runs it for the same page once resumed", async () => {
    const { bot, routine, load } = await loading();
    await service.pause(routine.id);
    await load();
    expect(await runsOf(routine.id)).toEqual([]);
    expect(await postedIn(bot)).toEqual([]);

    await service.resume(routine.id);
    const { nextRunAt } = (await routineOf(routine.id))!;
    await tickRoutines(routinesHost(), new Date(nextRunAt!.getTime() + 1000));
    expect(await settled(routine.id)).toMatchObject([{ status: "delivered" }]);
  });

  it("counts a run started by hand meanwhile, and ends after the number asked for", async () => {
    const { routine, load } = await loading({ ends: { afterRuns: 2 } });
    await service.runNow(routine.id);
    await settled(routine.id);
    await load();
    expect(await settled(routine.id)).toHaveLength(2);
    expect(await routineOf(routine.id)).toMatchObject({ runCount: 2, enabled: false });
  });
});
