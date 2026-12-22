import { describe, expect, it, vi } from "vite-plus/test";
import { addLogForwarder, type LogRecord } from "@groot/core/logger";
import { logFailedTurnStep, settle } from "../../../apps/web/src/server/api/bots/bots.settled";

const state = { messages: [], busy: false, queued: [] };

describe("settle", () => {
  it("runs the steps in order and shares one transcript read", async () => {
    const readChat = vi.fn().mockResolvedValue(state);
    const order: string[] = [];
    await settle({ readChat } as never, 5, [
      { name: "a", run: async (c) => order.push(`a:${(await c.chat()) === state}`) },
      { name: "b", run: async () => order.push("b") },
      { name: "c", run: async (c) => order.push(`c:${(await c.chat()) === state}`) },
    ]);
    expect(order).toEqual(["a:true", "b", "c:true"]);
    expect(readChat).toHaveBeenCalledTimes(1);
    expect(readChat).toHaveBeenCalledWith(5);
  });

  it("never reads the transcript when no step needs it", async () => {
    const readChat = vi.fn();
    await settle({ readChat } as never, 5, [{ name: "a", run: async () => undefined }]);
    expect(readChat).not.toHaveBeenCalled();
  });

  it("tells the steps when the reply started, from the busy flip", async () => {
    const seen: (number | undefined)[] = [];
    await settle({ readChat: vi.fn() } as never, 5, [
      { name: "a", run: async (c) => seen.push(c.startedAt) },
    ]);
    await settle(
      { readChat: vi.fn() } as never,
      5,
      [{ name: "a", run: async (c) => seen.push(c.startedAt) }],
      1234,
    );
    expect(seen).toEqual([undefined, 1234]);
  });

  it("keeps going past a failed step", async () => {
    const ran: string[] = [];
    await settle({ readChat: vi.fn() } as never, 5, [
      {
        name: "boom",
        run: async () => {
          throw new Error("boom");
        },
      },
      { name: "after", run: async () => ran.push("after") },
    ]);
    expect(ran).toEqual(["after"]);
  });
});

describe("the failed turn log", () => {
  const bot = { id: "bot-1", name: "Chief" };
  const failed = {
    id: "a1",
    role: "assistant",
    text: "",
    status: "error",
    error: "400: property 'reasoning_content' is unsupported",
    model: "some-model",
    createdAt: 2_000,
  };

  async function logsOf(message: object, startedAt: number | undefined): Promise<LogRecord[]> {
    const records: LogRecord[] = [];
    const stop = addLogForwarder((record) => records.push(record));
    try {
      await logFailedTurnStep().run({
        conversationId: 5,
        chat: async () => ({ messages: [message], busy: false, queued: [] }) as never,
        owner: async () => ({ kind: "task", bot, taskId: "task-1" }) as never,
        ...(startedAt === undefined ? {} : { startedAt }),
      });
    } finally {
      stop();
    }
    return records;
  }

  it("logs a task's failed turn as an error with where it happened", async () => {
    const records = await logsOf(failed, 1_000);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      level: "error",
      msg: "Bot turn failed",
      error: { message: "400: property 'reasoning_content' is unsupported" },
      conversationId: 5,
      conversationKind: "task",
      taskId: "task-1",
      botId: "bot-1",
      model: "some-model",
    });
  });

  it("logs a turn that failed before any reply, but not one the owner stopped", async () => {
    const unanswered = {
      id: "u1",
      role: "user",
      text: "Hello",
      status: "unanswered",
      createdAt: 900,
    };
    expect(await logsOf({ ...unanswered, error: "No model" }, 1_000)).toMatchObject([
      { level: "error", msg: "Bot turn failed", error: { message: "No model" } },
    ]);
    expect(
      await logsOf({ ...unanswered, error: "Stopped before a reply started." }, 1_000),
    ).toEqual([]);
  });

  it("stays quiet for a finished turn and for an error an earlier turn left", async () => {
    const { error: _error, ...rest } = failed;
    expect(await logsOf({ ...rest, status: "done", text: "Hi" }, 1_000)).toEqual([]);
    expect(await logsOf(failed, 3_000)).toEqual([]);
    expect(await logsOf(failed, undefined)).toEqual([]);
  });
});
