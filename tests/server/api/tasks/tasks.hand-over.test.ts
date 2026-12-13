import { afterEach, describe, expect, it } from "vite-plus/test";
import type { Context as PiContext } from "@earendil-works/pi-ai";
import {
  fauxAssistantMessage,
  fauxText,
  fauxToolCall,
} from "../../../../packages/agent/src/testing";
import type { SideCaller } from "../../../../apps/web/src/server/api/bots/side-call";
import type { Task, TaskHandOver, TaskThread } from "../../../../apps/web/src/shared/api/tasks";
import { eq } from "drizzle-orm";
import { codeHandoffs, db } from "../../../../apps/web/src/server/db";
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
): Promise<{ id: string; conversationId: string }> {
  const made = await call<{ id: string; conversationId: string }>("/bots", {
    method: "POST",
    json: { name, description, modelId: TEST_MODEL },
  });
  expect(made.status).toBe(201);
  return made.body.data!;
}

async function task(id: string): Promise<Task> {
  const list = await call<Task[]>("/tasks");
  const found = list.body.data!.find((row) => row.id === id);
  if (!found) throw new Error(`Task ${id} is not listed`);
  return found;
}

const inState = (id: string, state: Task["state"]) =>
  until(async () => {
    const row = await task(id);
    return row.state === state ? row : undefined;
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
    const done = await inState(id, "review");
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

  it("falls back to a Home bot when no bot's area covers the request", async () => {
    await open({ reply: () => "On it." }, "0");
    await bot("Website", "Maintains the site");

    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Find a plumber" },
    });

    expect(handed.body.data).toMatchObject({ routed: "fallback", task: { bot: { name: "Home" } } });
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

    const asking = await inState(id, "needs_you");
    expect(asking.waits).toEqual({ approvals: 0, questions: 1 });
    const asked = await thread(id);
    expect(asked.messages.at(-1)).toMatchObject({ role: "assistant", tools: ["ask_owner"] });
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
    expect((await inState(id, "review")).result).toBe("Booked the aisle seat.");
  });

  it("reopens a finished task when the owner replies on it", async () => {
    await open({ reply: (text) => `Did: ${text}` });
    const travel = await bot("Travel");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Book a table", botId: travel.id },
    });
    const id = handed.body.data!.task.id;
    await inState(id, "review");
    await call(`/tasks/${id}`, { method: "PATCH", json: { status: "done" } });
    expect((await task(id)).state).toBe("done");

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
    expect(again.state).toBe("review");
  });

  it("is working while code it started still runs, and lists that code", async () => {
    await open({ reply: () => "I started the change." });
    const web = await bot("Website");
    const handed = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Rework billing", botId: web.id },
    });
    const id = handed.body.data!.task.id;
    const reported = await inState(id, "review");
    const [handoff] = await db
      .insert(codeHandoffs)
      .values({
        botId: web.id,
        conversationId: reported.conversationId,
        threadId: "t3code:42",
        title: "Rework billing",
        task: "Rework billing",
        idempotencyKey: "k-billing",
        status: "running",
      })
      .returning();

    expect(await task(id)).toMatchObject({
      state: "working",
      code: [{ threadId: "t3code:42", title: "Rework billing", running: true }],
    });

    await db
      .update(codeHandoffs)
      .set({ status: "finished" })
      .where(eq(codeHandoffs.id, handoff!.id));
    expect(await task(id)).toMatchObject({
      state: "review",
      code: [{ threadId: "t3code:42", title: "Rework billing", running: false }],
    });
  });

  it("refuses a reply on a to-do no bot holds", async () => {
    await open({});
    const made = await call<Task>("/tasks", { method: "POST", json: { title: "Buy milk" } });
    expect(made.body.data).toMatchObject({ state: "todo", bot: null });

    const replied = await call(`/tasks/${made.body.data!.id}/reply`, {
      method: "POST",
      json: { text: "hello" },
    });

    expect(replied.status).toBe(409);
  });
});
