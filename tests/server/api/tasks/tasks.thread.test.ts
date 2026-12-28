import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { notificationService } from "@groot/core/notification/notification.service";
import { fauxAssistantMessage } from "../../../../packages/agent/src/testing";
import type { ChatEvent, ChatPage } from "../../../../packages/agent/src";
import type {
  TaskHome,
  TaskHandOver,
  TaskThread,
} from "../../../../apps/web/src/core-plugins/tasks/contract";
import { tasksHost } from "../../../../apps/web/src/core-plugins/tasks/server/tasks.host";
import { followTaskThread } from "../../../../apps/web/src/core-plugins/tasks/server/tasks.work";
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

const token = await authToken("tasks-thread@example.com", 991_377);

let app: TestApp;
let stop: (() => Promise<void>) | undefined;

async function open(reply: (text: string) => string): Promise<void> {
  const runtime = await openAppRuntime({ reply });
  await resetAppTables();
  stop = startTestSettled(runtime, { plugins: ["tasks"] });
  app = createTestApp();
}

afterEach(async () => {
  await stop?.();
  stop = undefined;
  await closeAppRuntime();
});

const call = <T>(path: string, init: { method?: string; json?: unknown } = {}) =>
  api<T>(app, `/api/v1${path}`, { ...init, token });

async function bot(name: string): Promise<string> {
  const made = await call<{ id: string }>("/bots", {
    method: "POST",
    json: { name, modelId: TEST_MODEL },
  });
  return made.body.data!.id;
}

async function handed(text: string, botId: string): Promise<string> {
  const made = await call<TaskHandOver>("/tasks/hand-over", {
    method: "POST",
    json: { text, botId },
  });
  const id = made.body.data!.task.id;
  await until(async () => {
    const list = await call<TaskHome>("/tasks");
    return list.body.data!.tasks.find((row) => row.id === id)?.phase === "reported"
      ? true
      : undefined;
  }, "the first result");
  return id;
}

async function follow(
  id: string,
  onOpen: () => Promise<unknown>,
  done: (events: ChatEvent[]) => boolean,
): Promise<{ events: ChatEvent[]; ended: boolean }> {
  const response = await app.request(`/api/v1/tasks/${id}/stream`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.status).toBe(200);
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let opened = false;
  let ended = false;
  const events = () =>
    text
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => JSON.parse(line.slice("data:".length)) as ChatEvent | { type: "ping" })
      .filter((event): event is ChatEvent => event.type !== "ping");
  try {
    while (!done(events())) {
      const { value, done: closed } = await reader.read();
      if (closed) {
        ended = true;
        break;
      }
      text += decoder.decode(value, { stream: true });
      if (!opened && text.includes('"snapshot"')) {
        opened = true;
        void onOpen();
      }
    }
  } finally {
    await reader.cancel();
  }
  return { events: events(), ended };
}

describe("following a task's thread", () => {
  it("opens with the thread so far, then sends the owner's reply and the bot's answer as they come", async () => {
    await open((text) => `Did: ${text}`);
    const id = await handed("Book a hotel", await bot("Travel"));

    const { events } = await follow(
      id,
      () =>
        call(`/tasks/${id}/reply`, {
          method: "POST",
          json: { requestId: "owner-reply-0001", text: "Add breakfast" },
        }),
      (seen) =>
        seen.some(
          (event) =>
            event.type === "upsert" &&
            event.message.role === "assistant" &&
            event.message.status === "done",
        ),
    );

    const [first] = events;
    expect(first).toMatchObject({ type: "snapshot", state: { busy: false } });
    expect(first?.type === "snapshot" && first.state.messages.map((m) => [m.role, m.text])).toEqual(
      [
        ["user", "Book a hotel"],
        ["assistant", "Did: Book a hotel"],
      ],
    );
    const sent = events.flatMap((event) =>
      event.type === "upsert" && event.message.role === "user" ? [event.message] : [],
    );
    expect(sent.at(-1)).toMatchObject({ requestId: "owner-reply-0001", text: "Add breakfast" });
    const answers = events.flatMap((event) =>
      event.type === "upsert" &&
      event.message.role === "assistant" &&
      event.message.status === "done"
        ? [event.message.id]
        : [],
    );
    expect(answers).toHaveLength(1);
    const after = (await call<TaskThread>(`/tasks/${id}/thread`)).body.data!;
    expect(after.messages.at(-1)).toMatchObject({ id: answers[0], text: "Did: Add breakfast" });
  });

  it("ends when the task moves to another bot, so the page follows the new thread", async () => {
    await open((text) => `Did: ${text}`);
    const id = await handed("Book a hotel", await bot("Travel"));
    const other = await bot("Concierge");

    const { ended } = await follow(
      id,
      () => call(`/tasks/${id}/move`, { method: "POST", json: { botId: other } }),
      () => false,
    );

    expect(ended).toBe(true);
  });

  it("answers 404 for a task that does not exist", async () => {
    await open((text) => text);
    const response = await app.request("/api/v1/tasks/nope/stream", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(404);
  });
});

describe("telling the owner about a task", () => {
  const pushes = () =>
    vi
      .mocked(notificationService.notify)
      .mock.calls.map(([note]) => [note.event, note.title, note.message, note.path]);

  beforeEach(() => {
    vi.spyOn(notificationService, "notify").mockResolvedValue(undefined as never);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("says a task is ready for review, with its result and a link to it", async () => {
    await open((text) => `Did: ${text}`);
    const id = await handed("Book a hotel", await bot("Travel"));

    expect(pushes()).toEqual([
      ["task.ready", "✅ Travel: Book a hotel", "Did: Book a hotel", `/tasks/${id}`],
    ]);
  });

  it("says nothing while the owner follows the task's thread", async () => {
    await open((text) => `Did: ${text}`);
    const id = await handed("Book a hotel", await bot("Travel"));
    vi.mocked(notificationService.notify).mockClear();

    const unfollow = await followTaskThread(tasksHost(), id, { write: () => {}, end: () => {} });
    await call(`/tasks/${id}/reply`, { method: "POST", json: { text: "Add breakfast" } });
    await until(async () => {
      const list = await call<TaskHome>("/tasks");
      return list.body.data!.tasks[0]!.result === "Did: Add breakfast" ? true : undefined;
    }, "the second result");
    unfollow();

    expect(pushes()).toEqual([]);
    const [read] = (await call<TaskHome>("/tasks")).body.data!.tasks;
    expect(read).toMatchObject({ phase: "reported", unread: false });
  });

  it("says a task went wrong when the model fails", async () => {
    const runtime = await openAppRuntime({
      respondWith: () =>
        fauxAssistantMessage("", { stopReason: "error", errorMessage: "Out of credit" }),
    });
    await resetAppTables();
    stop = startTestSettled(runtime, { plugins: ["tasks"] });
    app = createTestApp();
    const made = await call<TaskHandOver>("/tasks/hand-over", {
      method: "POST",
      json: { text: "Book a hotel", botId: await bot("Travel") },
    });
    const id = made.body.data!.task.id;
    await until(async () => {
      const list = await call<TaskHome>("/tasks");
      return list.body.data!.tasks[0]!.trouble ? true : undefined;
    }, "the trouble");

    expect(pushes()).toEqual([
      ["task.failed", "⚠️ Travel: Book a hotel", "Out of credit", `/tasks/${id}`],
    ]);
  });
});

describe("reading a task's older messages", () => {
  it("returns the messages before the one named, oldest first", async () => {
    await open((text) => `Did: ${text}`);
    const id = await handed("Book a hotel", await bot("Travel"));
    const { messages } = (await call<TaskThread>(`/tasks/${id}/thread`)).body.data!;

    const page = await call<ChatPage>(`/tasks/${id}/messages?before=${messages[1]!.id}&limit=5`);

    expect(page.status).toBe(200);
    expect(page.body.data!.messages.map((m) => [m.role, m.text])).toEqual([
      ["user", "Book a hotel"],
    ]);
    expect(page.body.data!.hasMore).toBe(false);
  });
});
