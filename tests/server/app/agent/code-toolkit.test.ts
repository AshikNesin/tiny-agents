import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { ToolExecutionApi, ToolExecutionResult } from "@earendil-works/pi-durable";
import { describe, expect, it } from "vite-plus/test";
import {
  codeBrief,
  createCodeToolkit,
  type CodeStore,
  type CodeTaskRecord,
} from "../../../../packages/agent/src/toolkits/code";

function fakeApi(memos = new Map<string, unknown>()): ToolExecutionApi {
  return {
    conversationId: 7,
    taskId: 3,
    snapshot: async () => ({ sessionId: "session-1" }),
    memo: async (key: string, ...rest: unknown[]) => {
      if (rest.length === 2) {
        memos.set(key, rest[0]);
        return rest[0];
      }
      return memos.get(key);
    },
  } as unknown as ToolExecutionApi;
}

async function run(store: CodeStore, name: string, args: Record<string, unknown>, api = fakeApi()) {
  const capability = createCodeToolkit({ store });
  const tool = (capability.extension.tools ?? []).find((t) => t.name === name)!;
  const result = (await tool.execute(
    args as never,
    api,
    BACKGROUND_CONTEXT,
  )) as ToolExecutionResult;
  const text = (result.output ?? []).map((b) => (b.type === "text" ? b.text : "")).join("");
  return { ...result, text };
}

const RECORD: CodeTaskRecord = {
  task: "h1",
  title: "fix the login test",
  repo: "acme/web",
  state: "Working",
  summary: null,
  question: null,
  threads: [],
  pullRequests: [],
  worker: "t3",
  note: null,
};

function fakeStore() {
  const calls: Array<{ method: string; input: unknown }> = [];
  const store: CodeStore = {
    route: async (input) => {
      calls.push({ method: "route", input });
      return { where: "t3" };
    },
    start: async (input) => {
      calls.push({ method: "start", input });
      return { ...RECORD, repo: input.repo ?? null };
    },
    send: async (input) => {
      calls.push({ method: "send", input });
      if (input.task === "hX") return { error: "There is no such task." };
      return { task: input.task ?? "hLatest", worker: "t3" };
    },
    stop: async (input) => {
      calls.push({ method: "stop", input });
      return { task: input.task ?? "hLatest", stopping: true, worker: "t3" };
    },
  };
  return { store, calls };
}

describe("code toolkit", () => {
  it("offers start, send and stop, and nothing to poll with", () => {
    const { store } = fakeStore();
    const names = (createCodeToolkit({ store }).extension.tools ?? []).map((t) => t.name);
    expect(names).toEqual(["code_start", "code_send", "code_stop"]);
  });

  it("hands the brief and the repository to the store, and returns at once with the card", async () => {
    const { store, calls } = fakeStore();
    const result = await run(store, "code_start", {
      goal: "fix the login test",
      done_when: "pnpm test passes",
      constraints: "no new dependencies",
      pointers: "tests/login.test.ts",
      repo: "acme/web",
    });
    expect(calls.map((call) => call.method)).toEqual(["route", "start"]);
    expect(calls[1]!.input).toEqual({
      conversationId: 7,
      brief:
        "Goal: fix the login test\n\nDone when: pnpm test passes\n\nConstraints: no new dependencies\n\nPointers: tests/login.test.ts",
      repo: "acme/web",
      idempotencyKey: "pi:session-1:3",
      route: { where: "t3" },
    });
    expect(result.text).toBe(
      'T3 Code has "fix the login test" (h1) for acme/web. The result arrives here as "Reply from T3 Code"; do not poll.',
    );
    expect(result.details).toEqual({
      code: { id: "h1", title: "fix the login test", repo: "acme/web" },
    });
  });

  it("starts with no repository when the bot names none", async () => {
    const { store, calls } = fakeStore();
    const result = await run(store, "code_start", { goal: "tidy the readme" });
    expect(calls[1]!.input).toEqual({
      conversationId: 7,
      brief: "tidy the readme",
      idempotencyKey: "pi:session-1:3",
      route: { where: "t3" },
    });
    expect(result.text).toBe(
      'T3 Code has "fix the login test" (h1). The result arrives here as "Reply from T3 Code"; do not poll.',
    );
    expect(result.details).toEqual({ code: { id: "h1", title: "fix the login test", repo: null } });
  });

  it("writes a brief that is only the goal when nothing else is given", () => {
    expect(codeBrief({ goal: "tidy the readme" })).toBe("tidy the readme");
    expect(codeBrief({ goal: "tidy the readme", pointers: "README.md" })).toBe(
      "Goal: tidy the readme\n\nPointers: README.md",
    );
  });

  it("fails the call with the store's words when T3 Code cannot take the task", async () => {
    const { store } = fakeStore();
    store.start = async () => ({ error: "T3 Code is offline or not set up." });
    const result = await run(store, "code_start", { goal: "x" });
    expect(result).toMatchObject({ isError: true, text: "T3 Code is offline or not set up." });
    expect(result.details).toBeUndefined();
  });

  it("never sends twice when pi-durable replays the call", async () => {
    const { store, calls } = fakeStore();
    const api = fakeApi();
    const first = await run(store, "code_send", { task: "h1", message: "use pnpm" }, api);
    expect(first.text).toBe('Sent to h1. The result arrives here as "Reply from T3 Code".');
    const replay = await run(store, "code_send", { task: "h1", message: "use pnpm" }, api);
    expect(calls.filter((c) => c.method === "send")).toHaveLength(1);
    expect(replay.text).toBe("Sent to h1.");
    const other = await run(store, "code_send", { task: "hX", message: "hi" });
    expect(other).toMatchObject({ isError: true, text: "There is no such task." });
  });

  it("sends to this chat's latest task when none is named, keyed to the durable tool task", async () => {
    const { store, calls } = fakeStore();
    const result = await run(store, "code_send", { message: "go" });
    expect(calls[0]!.input).toEqual({
      conversationId: 7,
      idempotencyKey: "pi:session-1:3",
      message: "go",
    });
    expect(result.text).toBe('Sent to hLatest. The result arrives here as "Reply from T3 Code".');
  });

  it("stops a task, and says when it was not being worked on", async () => {
    const { store, calls } = fakeStore();
    const stopped = await run(store, "code_stop", { task: "h1" });
    expect(calls[0]!.input).toEqual({ conversationId: 7, task: "h1" });
    expect(stopped.text).toBe(
      "h1: T3 Code was told to stop. It shows stopped once T3 Code's turn ends.",
    );
    const idle = await run(
      { ...store, stop: async () => ({ task: "h1", stopping: false, worker: "t3" }) },
      "code_stop",
      { task: "h1" },
    );
    expect(idle.text).toBe("h1 was not being worked on.");
  });
});
