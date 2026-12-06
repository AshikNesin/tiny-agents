import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { toast } from "sonner";
import { NO_CAPABILITIES } from "@tiny-agents/code/contracts";
import { useCodeThread } from "@/lib/code/use-thread";
import { useCodeStore } from "@/store/code";
import type { HarnessInfo, ThreadSnapshot, ThreadSummary, TranscriptItem } from "@/lib/code/api";
import { ApiFailure, fakeApi } from "../fakes/api";
import { codeStreams } from "../../../apps/web/src/shared/api/code";
import { streamAt } from "../fakes/sse";
import { AppQueryProvider } from "../query-provider";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));
vi.mock("@/lib/sse", async () => (await import("../fakes/sse")).sseModule);

const agent: HarnessInfo = {
  id: "demo",
  kind: "demo",
  label: "Demo agent",
  status: { state: "connected" },
  capabilities: NO_CAPABILITIES,
  commands: [],
  ssh: { host: null, user: null, port: null, keyFile: null },
};

const row: ThreadSummary = {
  id: "demo:a",
  projectId: "p1",
  instanceId: "demo",
  kind: "demo",
  nativeId: "a",
  title: "Fix the login",
  cwd: "/repo",
  model: null,
  parentId: null,
  createdAt: "2026-11-05T00:00:00Z",
  updatedAt: "2026-11-05T00:00:00Z",
  working: false,
  archived: false,
  cursor: 4,
  unread: true,
};

const user = (id: string, text: string): TranscriptItem => ({
  kind: "user",
  id,
  text,
  attachments: [],
});

const snapshot = (items: TranscriptItem[], cursor = 4): ThreadSnapshot => ({
  thread: { ...row, cursor },
  items,
  settings: { model: null, effort: null, permissionMode: null },
  queued: [],
  jobs: [],
  children: [],
  context: { used: 0 },
  costUsd: 0,
});

const events = () => streamAt(codeStreams.threadEvents, { id: "demo:a" });

let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  api = fakeApi();
  api.post("/code/threads/:id/seen", () => ({ seen: 4 }));
  api.get("/code/threads/:id", () => snapshot([]));
  useCodeStore.setState({ threads: [row], harnesses: [agent] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const open = (onReplaced?: () => void) =>
  renderHook(() => useCodeThread("demo:a", agent, onReplaced), { wrapper: AppQueryProvider });

const seen = () => api.sent<{ cursor: number }>("POST", "/code/threads/demo%3Aa/seen");

describe("a Code thread handle", () => {
  it("marks the thread seen 600 ms after its cursor moves, and waits while the tab is hidden", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const { result } = open();
    events().send({ type: "snapshot", snapshot: snapshot([user("u1", "Fix it")]) });
    expect(result.current.row?.title).toBe("Fix the login");

    await act(async () => vi.advanceTimersByTime(599));
    expect(seen()).toHaveLength(0);
    await act(async () => vi.advanceTimersByTime(1));
    expect(seen().map((request) => request.body)).toEqual([{ cursor: 4 }]);
    expect(useCodeStore.getState().threads?.[0]).toMatchObject({ unread: false, followed: true });

    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    try {
      events().send({ type: "thread", thread: { ...row, cursor: 5 } });
      await act(async () => vi.advanceTimersByTime(600));
      expect(seen()).toHaveLength(1);

      visibility.mockReturnValue("visible");
      await act(async () => document.dispatchEvent(new Event("visibilitychange")));
      expect(seen().map((request) => request.body)).toEqual([{ cursor: 4 }, { cursor: 5 }]);
    } finally {
      visibility.mockRestore();
    }
  });

  it("rewinds to before a turn and the toast's Undo puts it back", async () => {
    api.post("/code/threads/:id/rewind", () => ({ filesRestored: true, replaced: "r1" }));
    api.post("/code/threads/:id/rewind/undo", () => ({ undone: true }));
    const onReplaced = vi.fn();
    const { result } = open(onReplaced);
    events().send({
      type: "snapshot",
      snapshot: snapshot([
        user("u1", "Fix the login"),
        { kind: "turn", id: "t1" },
        user("u2", "Add a test"),
      ]),
    });

    await act(() => result.current.rewind("u2", "Add two tests"));
    expect(api.sent("POST", "/code/threads/demo%3Aa/rewind").map((r) => r.body)).toEqual([
      { at: "u2", turn: 1, turns: 2, text: "Add two tests" },
    ]);
    expect(onReplaced).toHaveBeenCalledTimes(1);
    const [message, options] = vi.mocked(toast.success).mock.calls[0]!;
    expect(message).toBe("Went back to before that turn, files included");

    const undo = (options as { action: { label: string; onClick(): void } }).action;
    expect(undo.label).toBe("Undo");
    await act(async () => undo.onClick());
    expect(api.sent("POST", "/code/threads/demo%3Aa/rewind/undo").map((r) => r.body)).toEqual([
      { replaced: "r1" },
    ]);
    expect(onReplaced).toHaveBeenCalledTimes(2);
  });

  it("shows that the server refused the thread's stream", () => {
    const { result } = open();
    events().send({ type: "snapshot", snapshot: snapshot([]) });
    expect(result.current.error).toBeNull();

    events().refuse(404);

    expect(result.current.error).toBe("SSE 404");
  });

  it("says in a toast why an action failed, and reports that it did not happen", async () => {
    api.post("/code/threads/:id/interrupt", () => {
      throw new ApiFailure(409, "Nothing is running.", "NOT_RUNNING");
    });
    const { result } = open();
    events().send({ type: "snapshot", snapshot: snapshot([]) });

    let stopped: boolean | undefined;
    await act(async () => {
      stopped = await result.current.stop();
    });
    expect(stopped).toBe(false);
    expect(toast.error).toHaveBeenCalledWith("Nothing is running.");
  });
});
