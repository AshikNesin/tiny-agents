import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { eq } from "drizzle-orm";
import { createNamespaceKv } from "@groot/core/kv";
import { botCheckins, bots, db, tasks } from "../../../../apps/web/src/server/db";
import type { SideCaller } from "../../../../apps/web/src/server/api/bots/side-call";
import {
  checkIn,
  tickCheckins,
  tickMorning,
} from "../../../../apps/web/src/core-plugins/tasks/server/tasks.checkin";
import { tasksHost } from "../../../../apps/web/src/core-plugins/tasks/server/tasks.host";
import {
  checkinDue,
  latestSlot,
  exchangeAfter,
  parseVerdict,
  sameTitle,
  startOfLocalDay,
} from "../../../../apps/web/src/shared/checkin";
import { conversationRef } from "../../../../apps/web/src/server/api/bots/bots.conversation";
import type {
  Task,
  TaskHandOver,
  TaskHome,
  TaskThread,
} from "../../../../apps/web/src/core-plugins/tasks/contract";
import { api, createTestApp, type TestApp } from "../../helpers";
import {
  authToken,
  closeAppRuntime,
  openAppRuntime,
  resetAppTables,
  startTestSettled,
  TEST_MODEL,
  until,
} from "../../fixtures";

describe("when a check-in is due", () => {
  it("finds the latest slot of the owner's day", () => {
    expect(latestSlot(new Date("2026-12-14T06:00:00Z"), "Asia/Kolkata")).toEqual(
      new Date("2026-12-14T05:30:00Z"),
    );
    expect(latestSlot(new Date("2026-12-14T19:45:10Z"), "UTC")).toEqual(
      new Date("2026-12-14T17:00:00Z"),
    );
  });

  it("has no slot before the owner's morning", () => {
    expect(latestSlot(new Date("2026-12-14T01:00:00Z"), "Asia/Kolkata")).toBeNull();
    expect(checkinDue(new Date("2026-12-14T01:00:00Z"), null, "Asia/Kolkata")).toBe(false);
  });

  it("is due once per slot", () => {
    const now = new Date("2026-12-14T12:10:00Z");
    expect(checkinDue(now, null, "UTC")).toBe(true);
    expect(checkinDue(now, new Date("2026-12-14T10:59:00Z"), "UTC")).toBe(true);
    expect(checkinDue(now, new Date("2026-12-14T11:05:00Z"), "UTC")).toBe(false);
  });

  it("starts the day at the owner's midnight", () => {
    expect(startOfLocalDay(new Date("2026-12-14T06:00:00Z"), "Asia/Kolkata")).toEqual(
      new Date("2026-12-13T18:30:00Z"),
    );
  });
});

describe("the new part of a chat", () => {
  const line = (at: number, who: "owner" | "bot" = "owner") => ({
    id: `m${at}`,
    who,
    text: `line ${at}`,
    at,
  });

  it("is what came after the last line a check-in read", () => {
    expect(exchangeAfter([line(1), line(2, "bot"), line(3), line(4, "bot")], 2)).toEqual({
      lines: [line(3), line(4, "bot")],
      through: 4,
    });
  });

  it("is empty, and moves nothing, when no line is new", () => {
    expect(exchangeAfter([line(1), line(2, "bot")], 2)).toEqual({ lines: [], through: 2 });
  });

  it("keeps the last 24 lines of a long chat and still reads through its end", () => {
    const long = Array.from({ length: 30 }, (_, index) => line(index + 1));

    const { lines, through } = exchangeAfter(long, 0);

    expect(lines).toHaveLength(24);
    expect(lines[0]).toEqual(line(7));
    expect(through).toBe(30);
  });
});

describe("the check-in verdict", () => {
  it("reads a suggestion, its reason and the owner line it comes from", () => {
    expect(
      parseVerdict("SUGGEST: Draft the launch post\nWHY: You asked and it is not done.\nFROM: 3"),
    ).toEqual({
      handled: [],
      suggest: { title: "Draft the launch post", why: "You asked and it is not done.", from: 3 },
    });
  });

  it("reads the open suggestions the chat already dealt with", () => {
    expect(parseVerdict("HANDLED: S1, S3\nNOTHING")).toEqual({ handled: [1, 3], suggest: null });
  });

  it("takes a suggestion that names no owner line as nothing to do", () => {
    expect(parseVerdict("SUGGEST: Draft the launch post\nWHY: It would be nice.")).toEqual({
      handled: [],
      suggest: null,
    });
    expect(parseVerdict("I think you could draft a post.")).toEqual({ handled: [], suggest: null });
    expect(parseVerdict("")).toEqual({ handled: [], suggest: null });
  });

  it("matches a title whatever its case and punctuation", () => {
    expect(sameTitle("Draft the launch post.", "draft the Launch-post")).toBe(true);
    expect(sameTitle("Draft the launch post", "Draft the launch email")).toBe(false);
  });
});

const token = await authToken("checkin-owner@example.com", 991_401);
const DAY_MS = 24 * 60 * 60 * 1000;
const NOON = new Date("2026-12-14T12:00:00Z");
const AFTERNOON = new Date("2026-12-14T15:00:00Z");
const NEXT_NOON = new Date("2026-12-15T12:00:00Z");
const ASK = "Draft the launch post sometime this week";
const SUGGESTION = "SUGGEST: Draft the launch post\nWHY: You asked and it is not done.\nFROM: 1";

let app: TestApp;
let stop: (() => Promise<void>) | undefined;
let asked: string[];

async function open(
  reply: () => string | undefined,
  model: (text: string) => string = () => "Noted.",
) {
  const runtime = await openAppRuntime({ reply: model });
  await resetAppTables();
  await createNamespaceKv("TASKS").delete("briefDay");
  asked = [];
  const sideCaller: SideCaller = {
    complete: async (request) => {
      asked.push(request.user);
      return reply();
    },
  };
  stop = startTestSettled(runtime, { plugins: ["tasks"], sideCaller });
  app = createTestApp();
}

afterEach(async () => {
  await stop?.();
  stop = undefined;
  await closeAppRuntime();
});

const call = <T>(path: string, init: { method?: string; json?: unknown } = {}) =>
  api<T>(app, `/api/v1${path}`, { ...init, token });

async function bot(name: string, autonomy: "ask" | "look" | "prepare" | "act") {
  const made = await call<{ id: string }>("/bots", {
    method: "POST",
    json: { name, modelId: TEST_MODEL, autonomy, systemPrompt: "You run marketing." },
  });
  expect(made.status).toBe(201);
  const [row] = await db.select().from(bots).where(eq(bots.id, made.body.data!.id));
  return { ...row!, autonomy: row!.autonomy as "look" | "prepare" };
}

type Bot = Awaited<ReturnType<typeof bot>>;

let said = 0;

async function say(to: Bot, text: string) {
  said += 1;
  vi.setSystemTime(Date.now() + 60_000);
  const sent = await call(`/bots/${to.id}/messages`, {
    method: "POST",
    json: { requestId: `checkin-say-${Date.now()}-${said}`, text },
  });
  expect(sent.status).toBeLessThan(300);
  await until(async () => {
    const chat = await tasksHost().runtime.readChat(conversationRef(to.conversationId));
    const last = chat.messages.at(-1);
    return !chat.busy && last?.role === "assistant" && last.status === "done";
  }, "the bot to answer in its chat");
}

const listed = async () => (await call<TaskHome>("/tasks")).body.data!.tasks;
const check = (row: Bot, now: Date) => checkIn(tasksHost(), row, now, "UTC");
const suggestion = (title: string, botId: string, createdAt: Date) => ({
  title,
  botId,
  origin: "suggestion" as const,
  createdAt,
});

describe("a bot's check-in", () => {
  it("suggests the work an owner message left undone, and quotes that message", async () => {
    await open(() => SUGGESTION);
    const marketing = await bot("Marketing", "look");
    await say(marketing, ASK);

    expect(await check(marketing, NOON)).toEqual({ outcome: "suggested", followedUp: 0 });

    expect(await listed()).toMatchObject([
      {
        title: "Draft the launch post",
        description: `You asked and it is not done.\n\nFrom your chat: "${ASK}"`,
        origin: "suggestion",
        phase: "todo",
        ask: null,
        bot: { name: "Marketing" },
      },
    ]);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("Your instructions:\nYou run marketing.");
    expect(asked[0]).toContain(`The new chat:\n1. Owner: ${ASK}\n2. You: Noted.`);
  });

  it("reads each chat message once, so a quiet chat costs no model call", async () => {
    await open(() => SUGGESTION);
    const marketing = await bot("Marketing", "look");
    await say(marketing, ASK);
    await check(marketing, NOON);

    expect(await check(marketing, NOON)).toEqual({ outcome: "not_due", followedUp: 0 });
    expect(await check(marketing, AFTERNOON)).toEqual({ outcome: "nothing_new", followedUp: 0 });
    expect(await check(marketing, NEXT_NOON)).toEqual({ outcome: "nothing_new", followedUp: 0 });

    expect(asked).toHaveLength(1);
    expect(await listed()).toHaveLength(1);
  });

  it("shows a later check-in only what was said since, not the ask it already read", async () => {
    await open(() => SUGGESTION);
    const marketing = await bot("Marketing", "look");
    await say(marketing, ASK);
    await check(marketing, NOON);
    await say(marketing, "Also, good morning");

    expect((await check(marketing, AFTERNOON)).outcome).toBe("repeat");

    expect(asked[1]).toContain("The new chat:\n1. Owner: Also, good morning\n2. You: Noted.");
    expect(asked[1]).not.toContain(`Owner: ${ASK}`);
    expect(asked[1]).toContain("Open suggestions:\n- S1: Draft the launch post");
    expect(await listed()).toHaveLength(1);
  });

  it("waits until the chat has been quiet for half an hour", async () => {
    await open(() => SUGGESTION);
    const marketing = await bot("Marketing", "look");
    await say(marketing, ASK);
    const soon = new Date(Date.now() + 10 * 60 * 1000);
    const zone = latestSlot(soon, "UTC") ? "UTC" : "Asia/Tokyo";

    expect(await checkIn(tasksHost(), marketing, soon, zone)).toEqual({
      outcome: "unsettled",
      followedUp: 0,
    });
    expect(asked).toEqual([]);

    const later = new Date(soon.getTime() + 40 * 60 * 1000);
    const laterZone = latestSlot(later, "UTC") ? "UTC" : "Asia/Tokyo";
    expect((await checkIn(tasksHost(), marketing, later, laterZone)).outcome).toBe("suggested");
  });

  it("takes down an open suggestion the chat has since dealt with", async () => {
    let reply = SUGGESTION;
    await open(() => reply);
    const marketing = await bot("Marketing", "look");
    await say(marketing, ASK);
    await check(marketing, NOON);
    const [suggested] = await listed();
    await say(marketing, "Never mind, I wrote the launch post myself");
    reply = "HANDLED: S1\nNOTHING";

    expect((await check(marketing, AFTERNOON)).outcome).toBe("nothing");

    expect(await listed()).toEqual([]);
    const [row] = await db.select().from(tasks).where(eq(tasks.id, suggested!.id));
    expect(row).toMatchObject({ dismissReason: "Already done", dismissedAt: AFTERNOON });
  });

  it("drops a suggestion that points at the bot's own line instead of the owner's", async () => {
    await open(() => "SUGGEST: Tidy the changelog\nWHY: It would be nice.\nFROM: 2");
    const marketing = await bot("Marketing", "look");
    await say(marketing, ASK);

    expect((await check(marketing, NOON)).outcome).toBe("ungrounded");

    expect(await listed()).toEqual([]);
    expect((await check(marketing, AFTERNOON)).outcome).toBe("nothing_new");
  });

  it("starts a suggestion when the owner presses Start", async () => {
    await open(
      () => SUGGESTION,
      (text) => `Did: ${text}`,
    );
    const marketing = await bot("Marketing", "look");
    await say(marketing, ASK);
    await check(marketing, NOON);
    const [suggested] = await listed();

    const started = await call<Task>(`/tasks/${suggested!.id}/start`, { method: "POST" });

    expect(started.status).toBe(200);
    const done = await until(async () => {
      const [row] = await listed();
      return row?.phase === "reported" ? row : undefined;
    }, "the started suggestion to report");
    expect(done.result).toBe(
      `Did: Draft the launch post\n\nYou asked and it is not done.\n\nFrom your chat: "${ASK}"`,
    );
    expect((await call(`/tasks/${suggested!.id}/start`, { method: "POST" })).status).toBe(409);
  });

  it("does not offer a dismissed suggestion again", async () => {
    await open(() => SUGGESTION);
    const marketing = await bot("Marketing", "look");
    await say(marketing, ASK);
    await check(marketing, NOON);
    const [suggested] = await listed();

    const dismissed = await call(`/tasks/${suggested!.id}/dismiss`, {
      method: "POST",
      json: { reason: "Not relevant" },
    });
    await say(marketing, "About that launch post again");

    expect(dismissed.status).toBe(200);
    expect(await check(marketing, AFTERNOON)).toEqual({ outcome: "repeat", followedUp: 0 });
    expect(asked[1]).toContain(
      "Dismissed suggestions:\n- Draft the launch post (dismissed: Not relevant)",
    );
    expect(await listed()).toEqual([]);
    expect(
      (await call(`/tasks/${suggested!.id}/dismiss`, { method: "POST", json: { reason: "Bad" } }))
        .status,
    ).toBe(400);
  });

  it("starts the work itself when the bot may do the safe part", async () => {
    await open(() => SUGGESTION);
    const marketing = await bot("Marketing", "prepare");
    await say(marketing, ASK);

    await check(marketing, NOON);

    const done = await until(async () => {
      const [row] = await listed();
      return row?.phase === "reported" ? row : undefined;
    }, "the self-started task to report");
    expect(done).toMatchObject({ origin: "suggestion", title: "Draft the launch post" });
  });

  it("says nothing when the model finds nothing left undone", async () => {
    await open(() => "NOTHING");
    const marketing = await bot("Marketing", "look");
    await say(marketing, "How much refund would I get?");

    expect(await check(marketing, NOON)).toEqual({ outcome: "nothing", followedUp: 0 });
    expect(await listed()).toEqual([]);
    expect(await check(marketing, AFTERNOON)).toEqual({ outcome: "nothing_new", followedUp: 0 });
    expect(asked).toHaveLength(1);
  });

  it("asks no model for a bot nobody has written to", async () => {
    await open(() => SUGGESTION);
    const marketing = await bot("Marketing", "look");

    expect(await check(marketing, NOON)).toEqual({ outcome: "nothing_new", followedUp: 0 });
    expect(asked).toEqual([]);
    expect(await listed()).toEqual([]);
  });

  it("keeps an ask for the next day once the day's three suggestions are made", async () => {
    await open(() => SUGGESTION);
    const marketing = await bot("Marketing", "look");
    await db
      .insert(tasks)
      .values(
        ["One", "Two", "Three"].map((title) =>
          suggestion(title, marketing.id, new Date(NOON.getTime() - 3 * 60 * 60 * 1000)),
        ),
      );
    await say(marketing, ASK);

    expect(await check(marketing, NOON)).toEqual({ outcome: "over_budget", followedUp: 0 });
    expect(asked).toEqual([]);
    expect(await listed()).toHaveLength(3);

    expect((await check(marketing, NEXT_NOON)).outcome).toBe("suggested");
    expect((await listed()).map((row) => row.title)).toContain("Draft the launch post");
  });

  it("keeps an ask for the next check-in when no model answers", async () => {
    let reply: string | undefined;
    await open(() => reply);
    const marketing = await bot("Marketing", "look");
    await say(marketing, ASK);

    expect((await check(marketing, NOON)).outcome).toBe("no_model");
    reply = SUGGESTION;

    expect((await check(marketing, AFTERNOON)).outcome).toBe("suggested");
  });

  it("takes down a suggestion nobody started for a week", async () => {
    await open(() => "NOTHING");
    const marketing = await bot("Marketing", "look");
    await db
      .insert(tasks)
      .values([
        suggestion("Old", marketing.id, new Date(NOON.getTime() - 8 * DAY_MS)),
        suggestion("Recent", marketing.id, new Date(NOON.getTime() - 6 * DAY_MS)),
      ]);

    await tickCheckins(tasksHost(), NOON, "UTC");

    expect((await listed()).map((row) => row.title)).toEqual(["Recent"]);
    const [old] = await db.select().from(tasks).where(eq(tasks.title, "Old"));
    expect(old).toMatchObject({ dismissReason: "Expired", dismissedAt: NOON });
  });

  it("brings a 'Not now' suggestion back after a week, without asking a model", async () => {
    await open(() => SUGGESTION);
    const marketing = await bot("Marketing", "look");
    await say(marketing, ASK);
    await check(marketing, NOON);
    const [suggested] = await listed();
    await call(`/tasks/${suggested!.id}/dismiss`, { method: "POST", json: { reason: "Not now" } });
    const set = (dismissedAt: Date) =>
      db.update(tasks).set({ dismissedAt }).where(eq(tasks.id, suggested!.id));

    await set(new Date(NEXT_NOON.getTime() - 6 * DAY_MS));
    await tickCheckins(tasksHost(), AFTERNOON, "UTC");
    expect(await listed()).toEqual([]);

    await set(new Date(NEXT_NOON.getTime() - 8 * DAY_MS));
    await tickCheckins(tasksHost(), NEXT_NOON, "UTC");

    expect(await listed()).toMatchObject([{ id: suggested!.id, phase: "todo", ask: null }]);
    expect(asked).toHaveLength(1);
  });

  it("starts a bot that has never checked in at the beginning of its chat", async () => {
    await open(() => SUGGESTION);
    const marketing = await bot("Marketing", "look");
    await say(marketing, ASK);

    await check(marketing, NOON);

    const [row] = await db.select().from(botCheckins).where(eq(botCheckins.botId, marketing.id));
    expect(row).toMatchObject({ outcome: "suggested", checkedAt: NOON });
    expect(row!.seenAt).toBeGreaterThan(0);
    expect(row!.seenAt).toBeLessThanOrEqual(Date.now());
  });

  it("counts the open suggestions in the morning brief, once a day", async () => {
    await open(() => "NOTHING");
    const marketing = await bot("Marketing", "look");
    await db
      .insert(tasks)
      .values(["One", "Two", "Three"].map((title) => suggestion(title, marketing.id, NOON)));
    const pushed: string[] = [];
    const morning = new Date("2026-12-15T08:05:00Z");

    expect(await tickMorning(tasksHost(), morning, "UTC", (text) => pushed.push(text))).toBe(
      "3 ideas from your bots",
    );
    expect(
      await tickMorning(tasksHost(), new Date("2026-12-15T09:00:00Z"), "UTC", (text) =>
        pushed.push(text),
      ),
    ).toBeUndefined();
    expect(pushed).toEqual(["3 ideas from your bots"]);
  });

  it("sends no brief on a day with nothing to say, and none before the morning", async () => {
    await open(() => "NOTHING");
    const pushed: string[] = [];
    const push = (text: string) => pushed.push(text);

    expect(
      await tickMorning(tasksHost(), new Date("2026-12-15T03:00:00Z"), "UTC", push),
    ).toBeUndefined();
    expect(await tickMorning(tasksHost(), new Date("2026-12-15T08:05:00Z"), "UTC", push)).toBe("");
    expect(pushed).toEqual([]);
  });

  it("leaves a bot set to work only when asked alone", async () => {
    await open(() => SUGGESTION);
    await bot("Quiet", "ask");

    await tickCheckins(tasksHost(), NOON, "UTC");

    expect(asked).toEqual([]);
    expect(await listed()).toEqual([]);
  });

  it("still follows up for a bot that works only when asked", async () => {
    await open(
      () => "NOTHING",
      (text) =>
        text.startsWith("Check-in:")
          ? "Still nothing from Priya.\n\nWAITING ON: Priya to send the invoice"
          : "I asked for the invoice.\n\nWAITING ON: Priya to send the invoice",
    );
    const books = await bot("Books", "ask");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Get the March invoice", botId: books.id },
    });
    const id = handed.body.data!.task.id;
    await until(async () => (await listed())[0]?.phase === "waiting", "the task to wait");
    await db
      .update(tasks)
      .set({ updatedAt: new Date("2026-12-13T12:00:00Z") })
      .where(eq(tasks.id, id));

    await tickCheckins(tasksHost(), NOON, "UTC");

    await until(async () => {
      const read = (await call<TaskThread>(`/tasks/${id}/thread`)).body.data!;
      return read.messages.at(-1)?.text === "Still nothing from Priya." ? read : undefined;
    }, "the bot's follow-up reply");
    expect(asked).toEqual([]);
  });

  it("asks a bot to look again at a task that has waited a day", async () => {
    await open(
      () => "NOTHING",
      (text) =>
        text.startsWith("Check-in:")
          ? "Still nothing from Priya.\n\nWAITING ON: Priya to send the invoice"
          : "I asked for the invoice.\n\nWAITING ON: Priya to send the invoice",
    );
    const books = await bot("Books", "look");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Get the March invoice", botId: books.id },
    });
    const id = handed.body.data!.task.id;
    await until(async () => (await listed())[0]?.phase === "waiting", "the task to wait");
    await db
      .update(tasks)
      .set({ updatedAt: new Date("2026-12-13T12:00:00Z") })
      .where(eq(tasks.id, id));

    expect((await check(books, NOON)).followedUp).toBe(1);

    const thread = await until(async () => {
      const read = (await call<TaskThread>(`/tasks/${id}/thread`)).body.data!;
      return read.messages.at(-1)?.text === "Still nothing from Priya." ? read : undefined;
    }, "the bot's follow-up reply");
    expect(thread.messages.at(-2)).toMatchObject({ role: "user" });
    expect(thread.messages.at(-2)!.text.startsWith("Check-in:")).toBe(true);
    expect((await check(books, AFTERNOON)).followedUp).toBe(0);
  });
});
