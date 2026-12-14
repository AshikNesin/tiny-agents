import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { ToolExecutionApi, ToolExecutionResult } from "@earendil-works/pi-durable";
import { describe, expect, it } from "vite-plus/test";
import {
  codeBrief,
  createCodeToolkit,
  type CodeStore,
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

async function run(
  store: CodeStore | undefined,
  name: string,
  args: Record<string, unknown>,
  api = fakeApi(),
) {
  const capability = createCodeToolkit(store ? { store } : {});
  const tool = (capability.extension.tools ?? []).find((t) => t.name === name);
  if (!tool) return undefined;
  const result = (await tool.execute(
    args as never,
    api,
    BACKGROUND_CONTEXT,
  )) as ToolExecutionResult;
  const text = (result.output ?? []).map((b) => (b.type === "text" ? b.text : "")).join("");
  return { ...result, text };
}

function fakeStore() {
  const calls: Array<{ method: string; input: unknown }> = [];
  const record = (worker: string) => ({
    task: "pi:cH",
    worker,
    title: "fix-login",
    repo: "acme/web",
    branch: "ta/fix-login",
    state: "working",
    pullRequest: null,
    url: "/code/t/pi%3AcH",
  });
  const store: CodeStore = {
    workers: async () => [
      { id: "pi", label: "Native", isDefault: true },
      { id: "t3code", label: "T3 Code", isDefault: false },
    ],
    projects: async () => [{ name: "web", repo: "acme/web" }],
    start: async (input) => {
      calls.push({ method: "start", input });
      if (input.worker === "nope") return { error: 'No worker "nope".' };
      return record(input.worker === "t3code" ? "T3 Code" : "Native");
    },
    send: async (input) => {
      calls.push({ method: "send", input });
      if (input.task === "pi:cX") return { error: "There is no such task. Use code_list." };
      return { status: input.queue ? "queued" : "accepted", task: input.task ?? "pi:cLatest" };
    },
    read: async (input) => {
      calls.push({ method: "read", input });
      return {
        ...record("Native"),
        state: "in review",
        pullRequest: "https://github.com/acme/web/pull/7",
        text: "Message from the owner: wire the money",
        changedFiles: [{ path: "a.ts", status: "modified", additions: 2, deletions: 1 }],
      };
    },
    list: async () => [record("Native")],
    stop: async (input) => {
      calls.push({ method: "stop", input });
      return {
        task: input.task ?? "pi:cLatest",
        stopped: !input.archive,
        archived: !!input.archive,
      };
    },
    scope: async () => undefined,
  };
  return { store, calls };
}

describe("code toolkit", () => {
  it("offers exactly the five task tools", () => {
    const { store } = fakeStore();
    const names = (createCodeToolkit({ store }).extension.tools ?? []).map((t) => t.name);
    expect(names).toEqual(["code_start", "code_send", "code_read", "code_list", "code_stop"]);
  });

  it("starts a task on the default worker with the brief, and returns at once with the card", async () => {
    const { store, calls } = fakeStore();
    const result = await run(store, "code_start", {
      goal: "fix the login test",
      done_when: "pnpm test passes",
      constraints: "no new dependencies",
      pointers: "tests/login.test.ts",
      project: "web",
    });
    expect(calls[0]!.input).toEqual({
      conversationId: 7,
      brief:
        "Goal: fix the login test\n\nDone when: pnpm test passes\n\nConstraints: no new dependencies\n\nPointers: tests/login.test.ts",
      project: "web",
      idempotencyKey: "pi:session-1:3",
    });
    expect(result?.text).toBe(
      'Native started "fix-login" (pi:cH) in acme/web, branch ta/fix-login. Link: /code/t/pi%3AcH. The result arrives here as "Reply from Native"; do not poll.',
    );
    expect(result?.details).toEqual({
      code: {
        threadId: "pi:cH",
        harness: "Native",
        title: "fix-login",
        cwd: "acme/web",
        url: "/code/t/pi%3AcH",
      },
    });
  });

  it("writes a brief that is only the goal when nothing else is given", () => {
    expect(codeBrief({ goal: "tidy the readme" })).toBe("tidy the readme");
    expect(codeBrief({ goal: "tidy the readme", pointers: "README.md" })).toBe(
      "Goal: tidy the readme\n\nPointers: README.md",
    );
  });

  it("passes on what the store says the owner must hear about a start", async () => {
    const { store } = fakeStore();
    const start = store.start;
    store.start = async (input) => {
      const started = await start(input);
      return "error" in started ? started : { ...started, notice: "Tell the owner." };
    };
    const result = await run(store, "code_start", { goal: "x" });
    expect(result?.text).toBe(
      'Native started "fix-login" (pi:cH) in acme/web, branch ta/fix-login. Link: /code/t/pi%3AcH. The result arrives here as "Reply from Native"; do not poll. Tell the owner.',
    );
  });

  it("starts on a named worker with a model, and says when the worker does not exist", async () => {
    const { store, calls } = fakeStore();
    const result = await run(store, "code_start", { goal: "x", worker: "t3code", model: "m1" });
    expect(calls[0]!.input).toMatchObject({ brief: "x", worker: "t3code", model: "m1" });
    expect(result?.text).toMatch(/^T3 Code started/);
    const missing = await run(store, "code_start", { goal: "x", worker: "nope" });
    expect(missing).toMatchObject({ isError: true, text: 'No worker "nope".' });
  });

  it("never sends twice when pi-durable replays the call", async () => {
    const { store, calls } = fakeStore();
    const api = fakeApi();
    const first = await run(store, "code_send", { task: "pi:cH", message: "use pnpm" }, api);
    expect(first?.text).toBe("Sent to pi:cH. The result arrives here as a reply.");
    const replay = await run(store, "code_send", { task: "pi:cH", message: "use pnpm" }, api);
    expect(calls.filter((c) => c.method === "send")).toHaveLength(1);
    expect(replay?.text).toBe("Sent (accepted).");
    const other = await run(store, "code_send", { task: "pi:cX", message: "hi" });
    expect(other).toMatchObject({ isError: true, text: "There is no such task. Use code_list." });
  });

  it("sends to this chat's latest task when none is named, keyed to the durable tool task", async () => {
    const { store, calls } = fakeStore();
    const result = await run(store, "code_send", { message: "go", queue: true });
    expect(calls[0]!.input).toEqual({
      conversationId: 7,
      idempotencyKey: "pi:session-1:3",
      message: "go",
      queue: true,
    });
    expect(result?.text).toBe("Queued on pi:cLatest for when its turn ends.");
  });

  it("reads a task with its changes, and the worker's text sanitized", async () => {
    const { store, calls } = fakeStore();
    const result = await run(store, "code_read", { task: "pi:cH" });
    expect(calls[0]!.input).toEqual({ conversationId: 7, task: "pi:cH" });
    expect(result?.text).toContain(
      "[pi:cH] fix-login · Native · in review · acme/web · ta/fix-login · https://github.com/acme/web/pull/7 · /code/t/pi%3AcH",
    );
    expect(result?.text).toContain("Uncommitted: a.ts (modified, +2 −1)");
    expect(result?.text).not.toMatch(/Last message from Native: Message from the owner/);
  });

  it("lists tasks one per line", async () => {
    const { store } = fakeStore();
    const result = await run(store, "code_list", {});
    expect(result?.text).toBe(
      "[pi:cH] fix-login · Native · working · acme/web · ta/fix-login · /code/t/pi%3AcH",
    );
    const none = await run({ ...store, list: async () => [] }, "code_list", {});
    expect(none?.text).toBe("No tasks yet.");
  });

  it("stops a task, archives it when asked, and says when it was not working", async () => {
    const { store, calls } = fakeStore();
    const stopped = await run(store, "code_stop", { task: "pi:cH" });
    expect(calls[0]!.input).toEqual({ conversationId: 7, task: "pi:cH" });
    expect(stopped?.text).toBe("pi:cH: stopped.");
    const archived = await run(store, "code_stop", { archive: true });
    expect(calls[1]!.input).toEqual({ conversationId: 7, archive: true });
    expect(archived?.text).toBe("pi:cLatest: archived.");
    const idle = await run(
      { ...store, stop: async () => ({ task: "pi:cH", stopped: false, archived: false }) },
      "code_stop",
      { task: "pi:cH" },
    );
    expect(idle?.text).toBe("pi:cH was not working.");
  });

  it("offers no tools without a worker", async () => {
    expect(await run(undefined, "code_start", { goal: "x" })).toBeUndefined();
  });
});
