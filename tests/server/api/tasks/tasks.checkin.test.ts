import { afterEach, describe, expect, it } from "vite-plus/test";
import { eq } from "drizzle-orm";
import { createNamespaceKv } from "@groot/core/kv";
import {
  bots,
  codeProjects,
  codePullRequests,
  codeReviews,
  db,
  tasks,
} from "../../../../apps/web/src/server/db";
import type { SideCaller } from "../../../../apps/web/src/server/api/bots/side-call";
import {
  checkIn,
  tickCheckins,
  tickMorning,
} from "../../../../apps/web/src/server/api/tasks/tasks.checkin";
import { tasksHost } from "../../../../apps/web/src/server/api/tasks/tasks.work";
import {
  checkinDue,
  latestSlot,
  parseVerdict,
  sameTitle,
  startOfLocalDay,
} from "../../../../apps/web/src/shared/checkin";
import type { Task, TaskHandOver, TaskThread } from "../../../../apps/web/src/shared/api/tasks";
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

describe("the check-in verdict", () => {
  it("reads a suggestion and its reason", () => {
    expect(
      parseVerdict("SUGGEST: Draft the launch post\nWHY: You asked for it last week."),
    ).toEqual({
      kind: "suggest",
      title: "Draft the launch post",
      why: "You asked for it last week.",
      rank: 1,
    });
    expect(parseVerdict("SUGGEST: Renew the domain\nWHY: It lapses.\nURGENCY: high")).toMatchObject(
      {
        rank: 2,
      },
    );
  });

  it("takes anything else as nothing to do", () => {
    expect(parseVerdict("NOTHING")).toEqual({ kind: "nothing" });
    expect(parseVerdict("I think you could draft a post.")).toEqual({ kind: "nothing" });
    expect(parseVerdict("")).toEqual({ kind: "nothing" });
  });

  it("matches a title whatever its case and punctuation", () => {
    expect(sameTitle("Draft the launch post.", "draft the Launch-post")).toBe(true);
    expect(sameTitle("Draft the launch post", "Draft the launch email")).toBe(false);
  });
});

const token = await authToken("checkin-owner@example.com", 991_401);
const NOON = new Date("2026-12-14T12:00:00Z");
const AFTERNOON = new Date("2026-12-14T15:00:00Z");
const EVENING = new Date("2026-12-14T18:00:00Z");
const SUGGESTION = "SUGGEST: Draft the launch post\nWHY: You asked for it last week.";

let app: TestApp;
let stop: (() => Promise<void>) | undefined;
let asked: string[];

async function open(
  reply: () => string | undefined,
  model: (text: string) => string = (text) => `Did: ${text}`,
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

const listed = async () => (await call<Task[]>("/tasks")).body.data!;
const check = (row: Awaited<ReturnType<typeof bot>>, now: Date) =>
  checkIn(tasksHost(), row, now, "UTC");

describe("a bot's check-in", () => {
  it("reads its repository, and checks again when a review arrives there", async () => {
    await open(() => "NOTHING");
    const site = await bot("Site", "look");
    const [project] = await db
      .insert(codeProjects)
      .values({
        name: "site",
        repoOwner: "acme",
        repoName: "site",
        baseBranch: "main",
        checkoutPath: "/tmp/acme-site",
      })
      .returning();
    await db.update(bots).set({ projectId: project!.id }).where(eq(bots.id, site.id));
    await db.insert(codePullRequests).values({
      threadId: "t3code:9",
      projectId: project!.id,
      number: 7,
      url: "https://example.test/acme/site/pull/7",
      title: "Speed up the build",
      headRef: "fast",
      baseRef: "main",
      draft: false,
      loopStatus: "needs_input",
      loopReason: "CI keeps failing on lint",
    });
    const withRepo = { ...site, projectId: project!.id };

    expect((await check(withRepo, NOON)).outcome).toBe("nothing");
    expect(asked[0]).toContain(
      "Your repository, acme/site, now:\n" +
        "- Your pull request #7 Speed up the build (ready, auto-fix: Needs you, CI keeps failing on lint)",
    );

    expect((await check(withRepo, AFTERNOON)).outcome).toBe("unchanged");
    await db.insert(codeReviews).values({
      projectId: project!.id,
      number: 9,
      url: "https://example.test/acme/site/pull/9",
      title: "Fix the footer",
      author: "priya",
      headRef: "footer",
      baseRef: "main",
      headSha: "abc",
    });

    expect((await check(withRepo, EVENING)).outcome).toBe("nothing");
    expect(asked[1]).toContain("- Pull request #9 Fix the footer by priya (waiting for a review)");
  });

  it("suggests a task the owner starts, and stays quiet until something changes", async () => {
    await open(() => SUGGESTION);
    const marketing = await bot("Marketing", "look");

    expect(await check(marketing, NOON)).toEqual({ outcome: "suggested", followedUp: 0 });

    expect(await listed()).toMatchObject([
      {
        title: "Draft the launch post",
        description: "You asked for it last week.",
        origin: "suggestion",
        state: "suggested",
        bot: { name: "Marketing" },
      },
    ]);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("Your instructions:\nYou run marketing.");
    expect(await check(marketing, NOON)).toEqual({ outcome: "not_due", followedUp: 0 });
    expect(await check(marketing, AFTERNOON)).toEqual({ outcome: "unchanged", followedUp: 0 });
    expect(asked).toHaveLength(1);
  });

  it("starts a suggestion when the owner presses Start", async () => {
    await open(() => SUGGESTION);
    const marketing = await bot("Marketing", "look");
    await check(marketing, NOON);
    const [suggested] = await listed();

    const started = await call<Task>(`/tasks/${suggested!.id}/start`, { method: "POST" });

    expect(started.status).toBe(200);
    const done = await until(async () => {
      const [row] = await listed();
      return row?.state === "review" ? row : undefined;
    }, "the started suggestion to report");
    expect(done.result).toBe("Did: Draft the launch post\n\nYou asked for it last week.");
    expect((await call(`/tasks/${suggested!.id}/start`, { method: "POST" })).status).toBe(409);
  });

  it("does not offer a dismissed suggestion again", async () => {
    await open(() => SUGGESTION);
    const marketing = await bot("Marketing", "look");
    await check(marketing, NOON);
    const [suggested] = await listed();

    const dismissed = await call(`/tasks/${suggested!.id}/dismiss`, { method: "POST" });

    expect(dismissed.status).toBe(200);
    expect(await listed()).toEqual([]);
    expect(await check(marketing, AFTERNOON)).toEqual({ outcome: "repeat", followedUp: 0 });
    expect(asked[1]).toContain("Dismissed suggestions:\n- Draft the launch post");
    expect(await listed()).toEqual([]);
  });

  it("starts the work itself when the bot may do the safe part", async () => {
    await open(() => SUGGESTION);
    const marketing = await bot("Marketing", "prepare");

    await check(marketing, NOON);

    const done = await until(async () => {
      const [row] = await listed();
      return row?.state === "review" ? row : undefined;
    }, "the self-started task to report");
    expect(done).toMatchObject({ origin: "suggestion", title: "Draft the launch post" });
  });

  it("says nothing when the model finds nothing worth doing", async () => {
    await open(() => "NOTHING");
    const marketing = await bot("Marketing", "look");

    expect(await check(marketing, NOON)).toEqual({ outcome: "nothing", followedUp: 0 });
    expect(await listed()).toEqual([]);
  });

  it("holds a suggestion past the day's three, and offers the most urgent held ones next morning", async () => {
    let reply = "SUGGEST: Tidy the changelog\nWHY: It is out of date.\nURGENCY: low";
    await open(() => reply);
    const marketing = await bot("Marketing", "look");
    await db.insert(tasks).values(
      ["One", "Two", "Three"].map((title) => ({
        title,
        botId: marketing.id,
        origin: "suggestion" as const,
        createdAt: new Date("2026-12-14T09:00:00Z"),
      })),
    );

    expect((await check(marketing, NOON)).outcome).toBe("held");
    reply = "SUGGEST: Renew the domain\nWHY: It lapses on Friday.\nURGENCY: high";
    await db.insert(tasks).values({
      title: "Changed",
      botId: marketing.id,
      status: "done",
      completedAt: new Date("2026-12-10T09:00:00Z"),
    });
    expect((await check(marketing, AFTERNOON)).outcome).toBe("held");
    expect((await listed()).map((row) => row.title).sort()).toEqual([
      "Changed",
      "One",
      "Three",
      "Two",
    ]);

    await db.delete(tasks).where(eq(tasks.title, "One"));
    await db.delete(tasks).where(eq(tasks.title, "Two"));
    const pushed: string[] = [];
    const brief = await tickMorning(tasksHost(), new Date("2026-12-15T08:05:00Z"), "UTC", (text) =>
      pushed.push(text),
    );

    expect(brief).toBe("3 suggested");
    expect(pushed).toEqual(["3 suggested"]);
    expect(
      (await listed()).filter((row) => row.state === "suggested").map((row) => row.title),
    ).toEqual(expect.arrayContaining(["Renew the domain", "Tidy the changelog", "Three"]));
    expect(
      await tickMorning(tasksHost(), new Date("2026-12-15T09:00:00Z"), "UTC", (text) =>
        pushed.push(text),
      ),
    ).toBeUndefined();
    expect(pushed).toHaveLength(1);
  });

  it("releases only as many held suggestions as the day has room for, most urgent first", async () => {
    await open(() => "NOTHING");
    const marketing = await bot("Marketing", "look");
    await db.insert(tasks).values(
      [
        ["Low", 0],
        ["High", 2],
        ["Normal A", 1],
        ["Normal B", 1],
      ].map(([title, rank], index) => ({
        title: String(title),
        rank: Number(rank),
        held: true,
        botId: marketing.id,
        origin: "suggestion" as const,
        createdAt: new Date(Date.UTC(2026, 11, 14, 9, index)),
      })),
    );

    await tickMorning(tasksHost(), new Date("2026-12-15T08:05:00Z"), "UTC", () => {});

    expect((await listed()).map((row) => row.title).sort()).toEqual([
      "High",
      "Normal A",
      "Normal B",
    ]);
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

  it("remembers why a suggestion was dismissed, and offers a 'Not now' one again after a week", async () => {
    await open(() => SUGGESTION);
    const marketing = await bot("Marketing", "look");
    await check(marketing, NOON);
    const [suggested] = await listed();

    const dismissed = await call(`/tasks/${suggested!.id}/dismiss`, {
      method: "POST",
      json: { reason: "Not now" },
    });

    expect(dismissed.status).toBe(200);
    await db
      .update(tasks)
      .set({ dismissedAt: new Date("2026-12-14T12:30:00Z") })
      .where(eq(tasks.id, suggested!.id));
    expect((await check(marketing, AFTERNOON)).outcome).toBe("repeat");
    expect(asked[1]).toContain(
      "Dismissed suggestions:\n- Draft the launch post (dismissed: Not now)",
    );
    await db
      .update(tasks)
      .set({ dismissedAt: new Date("2026-12-01T00:00:00Z") })
      .where(eq(tasks.id, suggested!.id));
    expect((await check(marketing, new Date("2026-12-14T17:05:00Z"))).outcome).toBe("suggested");
    expect(
      (await call(`/tasks/${suggested!.id}/dismiss`, { method: "POST", json: { reason: "Bad" } }))
        .status,
    ).toBe(400);
  });

  it("stops suggesting once six suggestions are held, without asking a model", async () => {
    await open(() => SUGGESTION);
    const marketing = await bot("Marketing", "look");
    await db.insert(tasks).values(
      ["One", "Two", "Three"].map((title) => ({
        title,
        botId: marketing.id,
        origin: "suggestion" as const,
        createdAt: new Date("2026-12-14T09:00:00Z"),
      })),
    );
    await db.insert(tasks).values(
      ["H1", "H2", "H3", "H4", "H5", "H6"].map((title) => ({
        title,
        held: true,
        botId: marketing.id,
        origin: "suggestion" as const,
      })),
    );

    expect(await check(marketing, NOON)).toEqual({ outcome: "over_budget", followedUp: 0 });
    expect(asked).toEqual([]);
    expect(await listed()).toHaveLength(3);
  });

  it("leaves a bot set to work only when asked alone", async () => {
    await open(() => SUGGESTION);
    await bot("Quiet", "ask");

    await tickCheckins(tasksHost(), NOON, "UTC");

    expect(asked).toEqual([]);
    expect(await listed()).toEqual([]);
  });

  it("stops asking for the day after three check-ins found nothing", async () => {
    await open(() => "NOTHING");
    const marketing = await bot("Marketing", "look");
    const at = (time: string) => new Date(`2026-12-${time}:05:00Z`);
    const more = (title: string) => db.insert(tasks).values({ title, botId: marketing.id });

    expect((await check(marketing, at("14T08"))).outcome).toBe("nothing");
    await more("One");
    expect((await check(marketing, at("14T11"))).outcome).toBe("nothing");
    await more("Two");
    expect((await check(marketing, at("14T14"))).outcome).toBe("nothing");
    await more("Three");
    expect((await check(marketing, at("14T17"))).outcome).toBe("backed_off");
    expect(asked).toHaveLength(3);

    expect((await check(marketing, at("15T08"))).outcome).toBe("nothing");
    expect(asked).toHaveLength(4);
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
    await until(async () => (await listed())[0]?.state === "waiting", "the task to wait");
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
    await until(async () => (await listed())[0]?.state === "waiting", "the task to wait");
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
