import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import type {
  Task,
  TaskHome,
  TaskSnoozed,
} from "../../../../apps/web/src/core-plugins/tasks/contract";
import { db, handoffs, tasks } from "../../../../apps/web/src/server/db";
import { closeSeenProposals } from "../../../../apps/web/src/core-plugins/tasks/server/tasks.service";
import { coreOptionDef, saveSetting } from "../../../../apps/web/src/server/api/options/options";
import { api, createTestApp, type TestApp } from "../../helpers";
import {
  authToken,
  closeAppRuntime,
  openAppRuntime,
  resetAppTables,
  startTestSettled,
  TEST_MODEL,
} from "../../fixtures";

const token = await authToken("tasks-home@example.com", 991_377);

let app: TestApp;
let stop: (() => Promise<void>) | undefined;

beforeEach(async () => {
  const runtime = await openAppRuntime();
  await resetAppTables();
  stop = startTestSettled(runtime, { plugins: ["tasks"] });
  app = createTestApp();
});

afterEach(async () => {
  await stop?.();
  stop = undefined;
  await closeAppRuntime();
});

const call = <T>(path: string, init: { method?: string; json?: unknown } = {}) =>
  api<T>(app, `/api/v1${path}`, { ...init, token });

const home = async () => (await call<TaskHome>("/tasks")).body.data!;

async function todo(title: string, dueAt: string): Promise<Task> {
  const made = await call<Task>("/tasks", { method: "POST", json: { title, dueAt } });
  expect(made.status).toBe(200);
  return made.body.data!;
}

async function bot(name: string): Promise<{ id: string; conversationId: string }> {
  const made = await call<{ id: string; conversationId: string }>("/bots", {
    method: "POST",
    json: { name, description: "", modelId: TEST_MODEL },
  });
  return made.body.data!;
}

const snooze = (key: string, until: string | null) =>
  call<TaskSnoozed>("/tasks/snooze", { method: "POST", json: { key, until } });

describe("GET /tasks", () => {
  it("counts each ask once, from to-dos and from a hand-off outside any task", async () => {
    await todo("Pay rent", "2026-11-05T09:00:00.000Z");
    await todo("Call the dentist", "2026-11-20T09:00:00.000Z");
    const coder = await bot("Coder");
    const [asking] = await db
      .insert(handoffs)
      .values({
        botId: coder.id,
        conversationId: coder.conversationId,
        idempotencyKey: "h-home",
        title: "Rework billing",
        brief: "Rework billing",
        status: "needs_user",
        question: "Which branch?",
      })
      .returning();

    const listed = await home();

    expect(listed.needsYou).toBe(2);
    expect(listed.tasks.map((row) => [row.title, row.ask?.summary ?? null])).toEqual(
      expect.arrayContaining([
        ["Pay rent", "Overdue"],
        ["Call the dentist", null],
      ]),
    );
    expect(listed.asks).toMatchObject([
      {
        key: `handoff:${asking!.id}`,
        kind: "handoff",
        title: "Rework billing",
        bot: { id: coder.id, name: "Coder" },
        ask: { kind: "answer", summary: "Which branch?" },
        snoozedUntil: null,
      },
    ]);
  });

  it("asks about the owner's own to-do by the end of the owner's day, in the owner's zone", async () => {
    const late = await todo("Water the plants", "2026-11-06T20:00:00.000Z");

    expect((await home()).tasks.find((row) => row.id === late.id)!.ask).toBeNull();

    saveSetting("timeZone", coreOptionDef("timeZone")!, "UTC");

    expect((await home()).tasks.find((row) => row.id === late.id)!.ask).toEqual({
      kind: "due",
      since: "2026-11-06T20:00:00.000Z",
      summary: "Due today",
    });
  });
});

describe("POST /tasks/snooze", () => {
  it("takes a snoozed ask out of the count until it is brought back", async () => {
    const rent = await todo("Pay rent", "2026-11-05T09:00:00.000Z");
    expect((await home()).needsYou).toBe(1);

    const snoozed = await snooze(`task:${rent.id}`, "2026-11-07T09:00:00.000Z");

    expect(snoozed.status).toBe(200);
    expect(snoozed.body.data).toEqual({ snoozedUntil: "2026-11-07T09:00:00.000Z" });
    const later = await home();
    expect(later.needsYou).toBe(0);
    expect(later.tasks[0]).toMatchObject({
      ask: { kind: "due" },
      snoozedUntil: "2026-11-07T09:00:00.000Z",
    });

    expect((await snooze(`task:${rent.id}`, null)).body.data).toEqual({ snoozedUntil: null });
    expect((await home()).needsYou).toBe(1);
  });

  it("brings an ask back at once when the time asked for has already passed", async () => {
    const rent = await todo("Pay rent", "2026-11-05T09:00:00.000Z");
    await snooze(`task:${rent.id}`, "2026-11-07T09:00:00.000Z");

    const past = await snooze(`task:${rent.id}`, "2026-11-01T09:00:00.000Z");

    expect(past.body.data).toEqual({ snoozedUntil: null });
    expect((await home()).needsYou).toBe(1);
  });

  it("refuses a key that names no kind of ask", async () => {
    const refused = await snooze("bot:anything", "2026-11-07T09:00:00.000Z");

    expect(refused.status).toBe(400);
  });
});

describe("closing a finished update the owner saw", () => {
  it("closes it 15 minutes after the owner saw it, and leaves an unseen one open", async () => {
    const travel = await bot("Travel");
    const row = (title: string, seenAt: Date | null) => ({
      title,
      status: "in_progress" as const,
      botId: travel.id,
      conversationId: null,
      result: "Booked",
      closeProposed: true,
      seenAt,
    });
    const [seen, unseen, recent] = await db
      .insert(tasks)
      .values([
        row("Book a table", new Date("2026-11-06T06:10:00.000Z")),
        row("Book a flight", null),
        row("Book a train", new Date("2026-11-06T06:20:00.000Z")),
      ])
      .returning();

    expect(await closeSeenProposals(new Date("2026-11-06T06:30:00.000Z"), new Set())).toBe(1);

    const status = async (id: string) =>
      (await db.select().from(tasks).where(eq(tasks.id, id)))[0]!.status;
    expect(await status(seen!.id)).toBe("done");
    expect(await status(unseen!.id)).toBe("in_progress");
    expect(await status(recent!.id)).toBe("in_progress");
  });
});
