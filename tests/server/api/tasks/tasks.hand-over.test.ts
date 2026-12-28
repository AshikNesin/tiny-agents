import { afterEach, describe, expect, it } from "vite-plus/test";
import type { Context as PiContext } from "@earendil-works/pi-ai";
import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
} from "../../../../packages/agent/src/testing";
import type { SideCaller } from "../../../../apps/web/src/server/api/bots/side-call";
import type {
  Task,
  TaskHandOver,
  TaskHome,
  TaskThread,
} from "../../../../apps/web/src/core-plugins/tasks/contract";
import { eq } from "drizzle-orm";
import { bots, db, handoffs, tasks, transition } from "../../../../apps/web/src/server/db";
import { onTasksChanged } from "../../../../apps/web/src/core-plugins/tasks/server/tasks.service";
import { tasksHost } from "../../../../apps/web/src/core-plugins/tasks/server/tasks.host";
import { followUp } from "../../../../apps/web/src/core-plugins/tasks/server/tasks.work";
import { api, createTestApp, type TestApp } from "../../helpers";
import {
  authToken,
  closeAppRuntime,
  openAppRuntime,
  resetAppTables,
  startTestSettled,
  TEST_MODEL,
  until,
  type TestRuntimeOptions,
} from "../../fixtures";
import { announceRoutineHealth } from "../../../../apps/web/src/server/api/plugin-events";

const token = await authToken("tasks-owner@example.com", 991_301);

let app: TestApp;
let stop: (() => Promise<void>) | undefined;
let runtime: Awaited<ReturnType<typeof openAppRuntime>>;

async function open(options: Partial<TestRuntimeOptions>, picks?: string): Promise<void> {
  runtime = await openAppRuntime(options);
  await resetAppTables();
  const sideCaller: SideCaller | undefined =
    picks === undefined ? undefined : { complete: async () => picks };
  stop = startTestSettled(runtime, { plugins: ["tasks"], ...(sideCaller ? { sideCaller } : {}) });
  app = createTestApp();
}

afterEach(async () => {
  await stop?.();
  stop = undefined;
  await closeAppRuntime();
});

const call = <T>(path: string, init: { method?: string; json?: unknown } = {}) =>
  api<T>(app, `/api/v1${path}`, { ...init, token });

async function bot(
  name: string,
  description = "",
  autonomy?: "ask" | "look" | "prepare" | "act",
): Promise<{ id: string; conversationId: string }> {
  const made = await call<{ id: string; conversationId: string }>("/bots", {
    method: "POST",
    json: { name, description, modelId: TEST_MODEL, ...(autonomy ? { autonomy } : {}) },
  });
  expect(made.status).toBe(201);
  return made.body.data!;
}

async function task(id: string): Promise<Task> {
  const list = await call<TaskHome>("/tasks");
  const found = list.body.data!.tasks.find((row) => row.id === id);
  if (!found) throw new Error(`Task ${id} is not listed`);
  return found;
}

type Seen = Task["phase"] | "asks";

const seenAs = (row: Task): Seen => (row.ask ? "asks" : row.phase);

const inState = (id: string, state: Seen) =>
  until(async () => {
    const row = await task(id);
    return seenAs(row) === state ? row : undefined;
  }, `the task to be ${state}`);

async function thread(id: string): Promise<TaskThread> {
  return (await call<TaskThread>(`/tasks/${id}/thread`)).body.data!;
}

describe("handing a task over", () => {
  it("gives it to the bot the router picked, runs it in its own thread and reports back", async () => {
    await open({ reply: (text) => `Booked: ${text}` }, "2");
    await bot("Website", "Maintains the site");
    const travel = await bot("Travel", "Books trips and hotels");

    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Book a hotel in Lisbon for Friday" },
    });

    expect(handed.status).toBe(201);
    expect(handed.body.data).toMatchObject({
      routed: "matched",
      task: {
        title: "Book a hotel in Lisbon for Friday",
        bot: { id: travel.id, name: "Travel" },
        origin: "you",
      },
    });
    const id = handed.body.data!.task.id;
    const done = await inState(id, "reported");
    expect(done.result).toBe("Booked: Book a hotel in Lisbon for Friday");
    expect(done.conversationId).not.toBe(travel.conversationId);
    expect((await thread(id)).messages.map((message) => message.tools)).toEqual([[], []]);
    expect((await thread(id)).messages.map((message) => [message.role, message.text])).toEqual([
      ["user", "Book a hotel in Lisbon for Friday"],
      ["assistant", "Booked: Book a hotel in Lisbon for Friday"],
    ]);
    const main = await until(async () => {
      const chat = await runtime.readChat(Number(travel.conversationId));
      return chat.messages.find((message) => message.role === "assistant");
    }, "the report in the bot's own chat");
    expect(main.text).toBe(
      "**Book a hotel in Lisbon for Friday**\n\nBooked: Book a hotel in Lisbon for Friday",
    );
  });

  it("gives the owner's default bot a request no bot's area covers, and makes no new bot", async () => {
    await open({ reply: () => "On it." }, "0");
    const chief = await bot("Chief", "Runs my day");
    await bot("Website", "Maintains the site");
    const marked = await call<{ isDefault: boolean }>(`/bots/${chief.id}/default`, {
      method: "PUT",
      json: { isDefault: true },
    });
    expect(marked.body.data).toMatchObject({ isDefault: true });

    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Find a plumber" },
    });

    expect(handed.status).toBe(201);
    expect(handed.body.data).toMatchObject({
      routed: "default",
      alternative: null,
      task: { bot: { id: chief.id, name: "Chief" } },
    });
    expect((await db.select({ name: bots.name }).from(bots)).map((row) => row.name).sort()).toEqual(
      ["Chief", "Website"],
    );
  });

  it("without a default, gives an unmatched request to the bot handed the most work", async () => {
    await open({ reply: () => "On it." }, "0");
    await bot("Website", "Maintains the site");
    const travel = await bot("Travel", "Books trips and hotels");
    for (const text of ["Book Lisbon", "Book Porto"]) {
      await call("/tasks/hand-over", { method: "POST", json: { text, botId: travel.id } });
    }
    await bot("Garden", "Looks after the plants");

    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Find a plumber" },
    });

    expect(handed.body.data).toMatchObject({ routed: "usual", task: { bot: { name: "Travel" } } });
  });

  it("refuses a hand-over with a clear message while the owner has no bot", async () => {
    await open({ reply: () => "On it." }, "1");

    const handed = await call("/tasks/hand-over", {
      method: "POST",
      json: { text: "Find a plumber" },
    });

    expect(handed.status).toBe(409);
    expect(JSON.stringify(handed.body)).toContain(
      "You have no bots yet. Create one, then hand work over.",
    );
    expect(await db.select({ id: bots.id }).from(bots)).toEqual([]);
  });

  it("uses the bot the owner chose without asking the router", async () => {
    await open({ reply: () => "Fixed." }, "1");
    await bot("Website", "Maintains the site");
    const travel = await bot("Travel", "Books trips and hotels");

    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Renew my passport", botId: travel.id },
    });

    expect(handed.body.data).toMatchObject({ routed: "chosen", task: { bot: { id: travel.id } } });
  });

  it("refuses a bot that does not exist", async () => {
    await open({});
    const handed = await call("/tasks/hand-over", {
      method: "POST",
      json: { text: "Renew my passport", botId: "missing" },
    });
    expect(handed.status).toBe(404);
  });

  it("marks the task as waiting when the bot names who it waits for", async () => {
    await open({
      reply: () => "I asked for the invoice.\n\nWAITING ON: Priya to send the invoice",
    });
    const books = await bot("Books");

    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Get the March invoice", botId: books.id },
    });

    const waiting = await inState(handed.body.data!.task.id, "waiting");
    expect(waiting.waitingFor).toBe("Priya to send the invoice");
    expect(waiting.result).toBe("I asked for the invoice.");
  });

  it("needs the owner while the bot asks a question, and goes on once it is answered", async () => {
    await open({
      respondWith: (context: PiContext) => {
        const answered = context.messages.some((message) => message.role === "toolResult");
        if (answered) return fauxAssistantMessage([fauxText("Booked the aisle seat.")]);
        return {
          ...fauxAssistantMessage([
            fauxToolCall("ask_owner", {
              questions: [
                { question: "Which seat?", options: [{ label: "Aisle" }, { label: "Window" }] },
              ],
            }),
          ]),
          stopReason: "toolUse" as const,
        };
      },
    });
    const travel = await bot("Travel");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Book my flight", botId: travel.id },
    });
    const id = handed.body.data!.task.id;

    const asking = await inState(id, "asks");
    expect(asking.waits).toEqual({ approvals: 0, questions: 1 });
    const asked = await thread(id);
    expect(asked.messages.at(-1)).toMatchObject({
      role: "assistant",
      tools: ["ask_owner"],
      toolCalls: [{ name: "ask_owner", status: "awaiting_answer" }],
    });
    const [wait] = asked.waits;
    expect(wait).toMatchObject({
      kind: "question",
      questions: [{ question: "Which seat?", options: [{ label: "Aisle" }, { label: "Window" }] }],
    });

    const answered = await call(`/tasks/${id}/questions/${wait!.taskId}`, {
      method: "POST",
      json: { answers: [{ selected: ["Aisle"] }] },
    });

    expect(answered.status).toBe(200);
    expect((await inState(id, "reported")).result).toBe("Booked the aisle seat.");
  });

  it("counts each question the bot asked, as its question card does", async () => {
    await open({
      respondWith: () => ({
        ...fauxAssistantMessage([
          fauxToolCall("ask_owner", {
            questions: [
              { question: "Which day?" },
              { question: "Which seat?" },
              { question: "Bags?" },
            ],
          }),
        ]),
        stopReason: "toolUse" as const,
      }),
    });
    const travel = await bot("Travel");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Book my flight", botId: travel.id },
    });

    const asking = await inState(handed.body.data!.task.id, "asks");

    expect(asking.waits).toEqual({ approvals: 0, questions: 3 });
  });

  it("tells the clients the task changed when its bot asks a question", async () => {
    await open({
      respondWith: () => ({
        ...fauxAssistantMessage([
          fauxToolCall("ask_owner", { questions: [{ question: "Aisle or window?" }] }),
        ]),
        stopReason: "toolUse" as const,
      }),
    });
    const travel = await bot("Travel");
    let conversation: number | undefined;
    const seen: number[] = [];
    const off = onTasksChanged(() => {
      if (conversation !== undefined) seen.push(runtime.pendingQuestions(conversation));
    });
    try {
      const handed = await call<TaskHandOver>("/tasks/hand-over", {
        method: "POST",
        json: { text: "Book my flight", botId: travel.id },
      });
      conversation = Number(handed.body.data!.task.conversationId);
      await until(() => runtime.pendingQuestions(conversation!) === 1, "the question");
      await until(() => seen.includes(1), "an announcement once the question waits");
    } finally {
      off();
    }
  });

  it("drops the bot's close proposal when the owner reopens a closed task", async () => {
    await open({ reply: () => "Booked the table.\n\nREADY TO CLOSE" });
    const travel = await bot("Travel");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Book a table", botId: travel.id },
    });
    const id = handed.body.data!.task.id;
    expect((await inState(id, "reported")).closeProposed).toBe(true);
    await call(`/tasks/${id}`, { method: "PATCH", json: { status: "done" } });

    const reopened = await call<Task>(`/tasks/${id}`, {
      method: "PATCH",
      json: { status: "in_progress" },
    });

    expect(reopened.body.data).toMatchObject({
      phase: "reported",
      result: "Booked the table.",
      closeProposed: false,
    });
  });

  it("reopens a finished task when the owner replies on it", async () => {
    await open({ reply: (text) => `Did: ${text}` });
    const travel = await bot("Travel");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Book a table", botId: travel.id },
    });
    const id = handed.body.data!.task.id;
    await inState(id, "reported");
    await call(`/tasks/${id}`, { method: "PATCH", json: { status: "done" } });
    expect((await task(id)).phase).toBe("done");

    const replied = await call<Task>(`/tasks/${id}/reply`, {
      method: "POST",
      json: { text: "Make it for four people" },
    });

    expect(replied.status).toBe(200);
    expect(replied.body.data!.status).toBe("in_progress");
    const again = await until(async () => {
      const row = await task(id);
      return row.result === "Did: Make it for four people" ? row : undefined;
    }, "the second result");
    expect(again.phase).toBe("reported");
  });

  it("is working while code it handed to T3 Code still runs, and lists that code", async () => {
    await open({ reply: () => "I started the change." });
    const web = await bot("Website");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Rework billing", botId: web.id },
    });
    const id = handed.body.data!.task.id;
    const reported = await inState(id, "reported");
    const [handoff] = await db
      .insert(handoffs)
      .values({
        botId: web.id,
        conversationId: reported.conversationId,
        title: "Rework billing",
        brief: "Rework billing",
        idempotencyKey: "k-billing",
        status: "running",
      })
      .returning();

    expect(await task(id)).toMatchObject({
      phase: "running",
      code: [{ id: handoff!.id, title: "Rework billing", status: "running", inTask: true }],
    });

    transition(db, handoffs, "done", eq(handoffs.id, handoff!.id), {
      summary: "Billing reworked.",
      pullRequests: '[{"url":"https://github.com/acme/web/pull/7","state":"open"}]',
    });
    expect(await task(id)).toMatchObject({
      phase: "reported",
      code: [
        {
          status: "done",
          summary: "Billing reworked.",
          pullRequests: [
            {
              url: "https://github.com/acme/web/pull/7",
              state: "unchecked",
              ci: null,
              claimedMerged: false,
            },
          ],
        },
      ],
    });
  });

  it("needs the owner while T3 Code asks them something, or when the code was never sent", async () => {
    await open({ reply: () => "I started the change." });
    const web = await bot("Website");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Rework billing", botId: web.id },
    });
    const id = handed.body.data!.task.id;
    const reported = await inState(id, "reported");
    const [handoff] = await db
      .insert(handoffs)
      .values({
        botId: web.id,
        conversationId: reported.conversationId,
        title: "Rework billing",
        brief: "Rework billing",
        idempotencyKey: "k-billing-waits",
        status: "running",
      })
      .returning();
    expect((await task(id)).phase).toBe("running");

    transition(db, handoffs, "needs_user", eq(handoffs.id, handoff!.id), {
      question: "Approve running the migration?",
    });
    expect(await task(id)).toMatchObject({
      phase: "running",
      ask: { kind: "answer", summary: "Approve running the migration?" },
      code: [{ status: "needs_user", question: "Approve running the migration?" }],
    });

    transition(db, handoffs, "done", eq(handoffs.id, handoff!.id));
    expect(await task(id)).toMatchObject({ phase: "reported", ask: null });
    await db.insert(handoffs).values({
      botId: web.id,
      conversationId: reported.conversationId,
      title: "Rework invoices",
      brief: "Rework invoices",
      idempotencyKey: "k-invoices-unsent",
      status: "unsent",
      summary: "T3 Code is offline.",
      createdAt: new Date(Date.now() + 1000),
    });
    expect(await task(id)).toMatchObject({ phase: "waiting", ask: null });
    await db
      .update(handoffs)
      .set({ createdAt: new Date(Date.now() - 7 * 60 * 60 * 1000) })
      .where(eq(handoffs.idempotencyKey, "k-invoices-unsent"));
    expect((await task(id)).ask).toMatchObject({ kind: "fix", summary: "T3 Code is offline." });
  });

  it("lets a bot set to do it and tell the owner work without asking first", async () => {
    await open({ reply: () => "Done." });
    const careful = await bot("Careful", "", "look");
    const trusted = await bot("Trusted", "", "act");
    const handOverTo = async (botId: string) => {
      const handed = await call<TaskHandOver>("/tasks/hand-over", {
        method: "POST",
        json: { text: "Renew the domain", botId },
      });
      return (await inState(handed.body.data!.task.id, "reported")).conversationId!;
    };

    expect(await runtime.yolo(Number(await handOverTo(careful.id)))).toBe(false);
    expect(await runtime.yolo(Number(await handOverTo(trusted.id)))).toBe(true);
  });

  it("lets a bot doing the safe part make easy-to-undo changes, and a suggesting bot ask", async () => {
    await open({
      respondWith: (context: PiContext) => {
        const ran = context.messages.some((message) => message.role === "toolResult");
        if (ran) return fauxAssistantMessage([fauxText("Added it.")]);
        return {
          ...fauxAssistantMessage([
            fauxToolCall("call_tool", {
              tool: "create_task",
              arguments: { title: "Buy stamps" },
            }),
          ]),
          stopReason: "toolUse" as const,
        };
      },
    });
    const safe = await bot("Safe", "", "prepare");
    const careful = await bot("Careful", "", "look");
    const handOverTo = async (botId: string) =>
      (
        await call<TaskHandOver>("/tasks/hand-over", {
          method: "POST",
          json: { text: "Remind me to buy stamps", botId },
        })
      ).body.data!.task.id;

    const done = await inState(await handOverTo(safe.id), "reported");
    expect(done.result).toBe("Added it.");
    expect((await call<TaskHome>("/tasks")).body.data!.tasks.map((row) => row.title)).toContain(
      "Buy stamps",
    );

    const asked = await inState(await handOverTo(careful.id), "asks");
    expect(asked.waits).toEqual({ approvals: 1, questions: 0 });
  });

  it("moves a task to another bot, which starts over knowing what was done", async () => {
    await open({ reply: (text) => `Did: ${text}` });
    const travel = await bot("Travel");
    const money = await bot("Money");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Pay the hotel", botId: travel.id },
    });
    const id = handed.body.data!.task.id;
    const first = await inState(id, "reported");

    const moved = await call<Task>(`/tasks/${id}/move`, {
      method: "POST",
      json: { botId: money.id },
    });

    expect(moved.status).toBe(200);
    expect(moved.body.data!.bot).toEqual({ id: money.id, name: "Money" });
    const second = await until(async () => {
      const row = await task(id);
      return row.result !== null && row.phase === "reported" ? row : undefined;
    }, "the second bot to report");
    expect(second.result).toBe(
      "Did: Pay the hotel\n\nAnother bot worked on this before you and reported:\n\nDid: Pay the hotel",
    );
    expect(second.conversationId).not.toBe(first.conversationId);
    expect(
      (await call(`/tasks/${id}/move`, { method: "POST", json: { botId: money.id } })).status,
    ).toBe(409);
    expect(
      (await call(`/tasks/${id}/move`, { method: "POST", json: { botId: "missing" } })).status,
    ).toBe(404);
  });

  it("hands the owner's own to-do to a bot, keeping its due date and priority", async () => {
    await open({ reply: (text) => `Did: ${text}` });
    const travel = await bot("Travel");
    const made = await call<Task>("/tasks", {
      method: "POST",
      json: {
        title: "Renew the passport",
        description: "Old one runs out in March",
        priority: "high",
        dueAt: "2026-11-06T17:00:00.000Z",
      },
    });
    const id = made.body.data!.id;
    expect(made.body.data!).toMatchObject({
      phase: "todo",
      ask: { kind: "due", since: "2026-11-06T17:00:00.000Z", summary: "Due today" },
    });

    const moved = await call<Task>(`/tasks/${id}/move`, {
      method: "POST",
      json: { botId: travel.id },
    });

    expect(moved.status).toBe(200);
    expect(moved.body.data!.bot).toEqual({ id: travel.id, name: "Travel" });
    const reviewed = await inState(id, "reported");
    expect(reviewed.result).toBe("Did: Renew the passport\n\nOld one runs out in March");
    expect(reviewed.priority).toBe("high");
    expect(reviewed.dueAt).toBe("2026-11-06T17:00:00.000Z");
  });

  it("keeps one default bot at a time, and lets the owner clear it", async () => {
    await open({});
    const chief = await bot("Chief");
    const ops = await bot("Ops");
    const flagged = async () =>
      (await db.select({ id: bots.id }).from(bots).where(eq(bots.isDefault, true))).map(
        (row) => row.id,
      );

    await call(`/bots/${chief.id}/default`, { method: "PUT", json: { isDefault: true } });
    expect(await flagged()).toEqual([chief.id]);
    await call(`/bots/${ops.id}/default`, { method: "PUT", json: { isDefault: true } });
    expect(await flagged()).toEqual([ops.id]);
    const listed = await call<{ id: string; isDefault: boolean }[]>("/bots");
    expect(
      Object.fromEntries(listed.body.data!.map((entry) => [entry.id, entry.isDefault])),
    ).toEqual({ [chief.id]: false, [ops.id]: true });
    await call(`/bots/${ops.id}/default`, { method: "PUT", json: { isDefault: false } });
    expect(await flagged()).toEqual([]);
  });

  it("marks a finished task as proposed to close, until the owner replies on it", async () => {
    await open({
      reply: (text) =>
        text === "Renew the domain" ? "Renewed it until 2028.\n\nREADY TO CLOSE" : "Looking again.",
    });
    const ops = await bot("Ops");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Renew the domain", botId: ops.id },
    });
    const id = handed.body.data!.task.id;

    const finished = await until(async () => {
      const row = await task(id);
      return row.result ? row : undefined;
    }, "the task to report");
    expect(finished).toMatchObject({
      phase: "reported",
      result: "Renewed it until 2028.",
      closeProposed: true,
    });
    expect((await thread(id)).messages.at(-1)!.text).toBe("Renewed it until 2028.");

    await call(`/tasks/${id}/reply`, { method: "POST", json: { text: "Check the invoice too" } });
    const again = await until(async () => {
      const row = await task(id);
      return row.result === "Looking again." ? row : undefined;
    }, "the second report");
    expect(again.closeProposed).toBe(false);
  });

  it("offers the router's second pick as the other bot the task could move to", async () => {
    await open({ reply: () => "On it." }, "2,1");
    const site = await bot("Website", "Maintains the site");
    const docs = await bot("Docs", "Writes the documentation");

    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Fix the typo on the pricing page" },
    });

    expect(handed.body.data).toMatchObject({
      routed: "matched",
      task: { bot: { id: docs.id, name: "Docs" } },
      alternative: { id: site.id, name: "Website" },
    });
  });

  it("starts a bot on a task that went wrong before it ran when the owner replies", async () => {
    await open({ reply: (text) => `Looked: ${text}` });
    const ops = await bot("Ops");
    await announceRoutineHealth({
      state: "trouble",
      routineId: "r1",
      routineName: "Backups",
      botId: ops.id,
      reason: "The disk is full.",
      status: "failed",
      streak: 2,
      paused: false,
    });
    const [listed] = (await call<TaskHome>("/tasks")).body.data!.tasks;
    expect(listed).toMatchObject({
      phase: "failed",
      ask: { kind: "fix", summary: "The disk is full." },
      conversationId: null,
    });

    const replied = await call<Task>(`/tasks/${listed!.id}/reply`, {
      method: "POST",
      json: { text: "Clear old snapshots" },
    });

    expect(replied.status).toBe(200);
    const done = await inState(listed!.id, "reported");
    expect(done.trouble).toBeNull();
    expect(done.result).toBe(
      'Looked: Schedule "Backups" went wrong\n\nYour schedule "Backups" did not finish. Find out ' +
        "why, and fix it if you can.\n\nWhat went wrong: The disk is full.\n\nThe owner says: " +
        "Clear old snapshots",
    );
  });

  async function askingTask(): Promise<string> {
    await open({
      respondWith: (context: PiContext) => {
        const answered = context.messages.some((message) => message.role === "toolResult");
        if (answered) return fauxAssistantMessage([fauxText("Booked the aisle seat.")]);
        return {
          ...fauxAssistantMessage([
            fauxToolCall("ask_owner", {
              questions: [
                { question: "Which seat?", options: [{ label: "Aisle" }, { label: "Window" }] },
              ],
            }),
          ]),
          stopReason: "toolUse" as const,
        };
      },
    });
    const travel = await bot("Travel");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Book my flight", botId: travel.id },
    });
    const id = handed.body.data!.task.id;
    await inState(id, "asks");
    return id;
  }

  it("holds a follow-up sent while the bot works and sends it once the turn ends", async () => {
    const id = await askingTask();

    const replied = await call(`/tasks/${id}/reply`, {
      method: "POST",
      json: { text: "Also add a meal", whenBusy: "followUp" },
    });

    expect(replied.status).toBe(200);
    expect((await thread(id)).queued).toMatchObject([
      { mode: "followUp", text: "Also add a meal" },
    ]);
    const [wait] = (await thread(id)).waits;
    await call(`/tasks/${id}/questions/${wait!.taskId}`, {
      method: "POST",
      json: { answers: [{ selected: ["Aisle"] }] },
    });
    const sent = await until(async () => {
      const now = await thread(id);
      return now.messages.some((m) => m.role === "user" && m.text === "Also add a meal")
        ? now
        : undefined;
    }, "the follow-up in the thread");
    expect(sent.queued).toEqual([]);
  });

  it("cancels a held follow-up before it runs, and 404s a message it never held", async () => {
    const id = await askingTask();
    await call(`/tasks/${id}/reply`, {
      method: "POST",
      json: { text: "Never mind", whenBusy: "followUp" },
    });
    const [held] = (await thread(id)).queued;

    const withdrawn = await call(`/tasks/${id}/messages/${held!.requestId}`, { method: "DELETE" });

    expect(withdrawn.status).toBe(200);
    expect(withdrawn.body.data).toEqual({ withdrawn: true });
    expect((await thread(id)).queued).toEqual([]);
    const unknown = await call(`/tasks/${id}/messages/task:nope`, { method: "DELETE" });
    expect(unknown.status).toBe(404);
  });

  it("refuses a reply on a to-do no bot holds", async () => {
    await open({});
    const made = await call<Task>("/tasks", { method: "POST", json: { title: "Buy milk" } });
    expect(made.body.data).toMatchObject({ phase: "todo", bot: null });

    const replied = await call(`/tasks/${made.body.data!.id}/reply`, {
      method: "POST",
      json: { text: "hello" },
    });

    expect(replied.status).toBe(409);
  });
});

describe("what a task reports to its bot's chat", () => {
  const reports = async (conversationId: string) =>
    (await runtime.readChat(Number(conversationId))).messages
      .filter((message) => message.role === "assistant")
      .map((message) => message.text);

  const withResult = (id: string, result: string) =>
    until(async () => ((await task(id)).result === result ? true : undefined), `result ${result}`);

  it("reports the first result, not the owner's back-and-forth, then the last result once done", async () => {
    await open({ reply: (text) => `Did: ${text}` });
    const travel = await bot("Travel");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Book a hotel", botId: travel.id },
    });
    const id = handed.body.data!.task.id;
    await inState(id, "reported");

    await call(`/tasks/${id}/reply`, { method: "POST", json: { text: "Add breakfast" } });
    await withResult(id, "Did: Add breakfast");
    await call(`/tasks/${id}/reply`, { method: "POST", json: { text: "Late checkout" } });
    await withResult(id, "Did: Late checkout");

    expect(await reports(travel.conversationId)).toEqual(["**Book a hotel**\n\nDid: Book a hotel"]);

    await call(`/tasks/${id}`, { method: "PATCH", json: { status: "done" } });
    await call(`/tasks/${id}`, { method: "PATCH", json: { status: "in_progress" } });
    await call(`/tasks/${id}`, { method: "PATCH", json: { status: "done" } });

    expect(await reports(travel.conversationId)).toEqual([
      "**Book a hotel**\n\nDid: Book a hotel",
      "**Book a hotel**\n\nDid: Late checkout",
    ]);
  });

  it("reports what a check-in the app started found", async () => {
    await open({ reply: (text) => (text.startsWith("Check-in") ? "The visa arrived." : "Asked.") });
    const travel = await bot("Travel");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Get my visa", botId: travel.id },
    });
    const id = handed.body.data!.task.id;
    await inState(id, "reported");

    await followUp(tasksHost(), id, new Date("2026-12-20T09:00:00Z"));
    await withResult(id, "The visa arrived.");

    expect(await reports(travel.conversationId)).toEqual([
      "**Get my visa**\n\nAsked.",
      "**Get my visa**\n\nThe visa arrived.",
    ]);
  });
});

describe("a task whose turn did not finish", () => {
  const LONG = Array.from({ length: 120 }, (_, index) => `word${index}`).join(" ");

  const reports = async (conversationId: string) =>
    (await runtime.readChat(Number(conversationId))).messages
      .filter((message) => message.role === "assistant")
      .map((message) => message.text);

  const replying = (id: string) =>
    until(async () => {
      const now = await thread(id);
      return now.messages.some((m) => m.status === "streaming" && m.text.length > 10)
        ? now
        : undefined;
    }, "a reply under way");

  it("keeps its earlier result and reports nothing when the owner stops a later reply", async () => {
    await open({
      reply: (text) => (text.includes("more") ? LONG : "Booked the hotel."),
      tokensPerSecond: 20,
    });
    const travel = await bot("Travel");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Book a hotel", botId: travel.id },
    });
    const id = handed.body.data!.task.id;
    await inState(id, "reported");
    await call(`/tasks/${id}/reply`, { method: "POST", json: { text: "Say more" } });
    await replying(id);

    const stopped = await call(`/tasks/${id}/stop`, { method: "POST" });

    expect(stopped.status).toBe(200);
    expect(await inState(id, "stopped")).toMatchObject({ result: "Booked the hotel.", ask: null });
    expect(await reports(travel.conversationId)).toEqual(["**Book a hotel**\n\nBooked the hotel."]);
  });

  it("is stopped, not reported, when the owner stops it before it reported anything", async () => {
    await open({ reply: () => LONG, tokensPerSecond: 20 });
    const travel = await bot("Travel");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Book a hotel", botId: travel.id },
    });
    const id = handed.body.data!.task.id;
    await replying(id);

    await call(`/tasks/${id}/stop`, { method: "POST" });

    const row = await inState(id, "stopped");
    expect(row).toMatchObject({ result: null, ask: null, unread: false });
    expect(await reports(travel.conversationId)).toEqual([]);
  });

  it("sends the whole request again after a start the bot never received", async () => {
    let refuse = true;
    await open({
      reply: (text) => `Got: ${text}`,
      hooks: () => [
        {
          id: "test-refusal",
          received: () => {
            if (!refuse) return undefined;
            refuse = false;
            return { refuse: "Not now." };
          },
        },
      ],
    });
    const travel = await bot("Travel");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Book a hotel\nNear the old town, two nights", botId: travel.id },
    });
    const id = handed.body.data!.task.id;
    expect(await task(id)).toMatchObject({
      phase: "failed",
      ask: { kind: "fix" },
      conversationId: null,
    });

    await call(`/tasks/${id}/reply`, { method: "POST", json: { text: "Try again" } });

    const done = await inState(id, "reported");
    expect(done.result).toContain("Near the old town, two nights");
    expect(done.result).toContain("The owner says: Try again");
  });

  it("settles a task whose result was never written, once the app starts again", async () => {
    await open({ reply: () => "Booked the hotel." });
    const travel = await bot("Travel");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Book a hotel", botId: travel.id },
    });
    const id = handed.body.data!.task.id;
    await inState(id, "reported");
    await stop?.();
    await db.update(tasks).set({ result: null }).where(eq(tasks.id, id));

    stop = startTestSettled(runtime, { plugins: ["tasks"] });

    expect((await inState(id, "reported")).result).toBe("Booked the hotel.");
    expect(await reports(travel.conversationId)).toEqual(["**Book a hotel**\n\nBooked the hotel."]);
  });
});
