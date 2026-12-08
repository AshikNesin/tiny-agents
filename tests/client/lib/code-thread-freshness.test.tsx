import { act, renderHook } from "@testing-library/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { codeKeys } from "@/lib/code/keys";
import { useThreadFreshness, useThreadWrote } from "@/lib/code/use-thread-freshness";
import { useCodeStore } from "@/store/code";
import type { ThreadSummary } from "@/lib/code/api";
import { codeStreams } from "../../../apps/web/src/shared/api/code";
import { streamAt } from "../fakes/sse";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

vi.mock("@/lib/sse", async () => (await import("../fakes/sse")).sseModule);

const row = (id: string, extra: Partial<ThreadSummary> = {}): ThreadSummary => ({
  id,
  projectId: "p1",
  instanceId: "demo",
  kind: "demo",
  nativeId: id,
  title: id,
  cwd: "/repo",
  model: null,
  parentId: null,
  createdAt: "2026-11-05T00:00:00Z",
  updatedAt: "2026-11-05T00:00:00Z",
  working: true,
  archived: false,
  cursor: 1,
  ...extra,
});

const changes = (id: string) => streamAt(codeStreams.threadChanges, { id });
const settle = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function useWatched(threadId: string, live: boolean) {
  useThreadFreshness(threadId, { live });
  const listings = useQuery({
    queryKey: codeKeys.fileList(threadId),
    queryFn: () => ++reads.files,
  });
  const pulls = useQuery({
    queryKey: [...codeKeys.threadPulls(threadId), { fresh: false }],
    queryFn: () => ++reads.pulls,
  });
  return { listings, pulls, client: useQueryClient() };
}

const reads = { files: 0, pulls: 0 };

const wrote = { reviewFiles: 0, checkpoints: 0, pulls: 0, files: 0 };

function useWriting(threadId: string) {
  useQuery({
    queryKey: codeKeys.reviewFiles(threadId, "base"),
    queryFn: () => ++wrote.reviewFiles,
  });
  useQuery({ queryKey: codeKeys.checkpoints(threadId), queryFn: () => ++wrote.checkpoints });
  useQuery({
    queryKey: [...codeKeys.threadPulls(threadId), { fresh: false }],
    queryFn: () => ++wrote.pulls,
  });
  useQuery({ queryKey: codeKeys.fileList(threadId), queryFn: () => ++wrote.files });
  return useThreadWrote(threadId);
}

const watch = (threadId: string, live = true) =>
  renderHook(({ id }) => useWatched(id, live), {
    wrapper: AppQueryProvider,
    initialProps: { id: threadId },
  });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  reads.files = 0;
  reads.pulls = 0;
  Object.assign(wrote, { reviewFiles: 0, checkpoints: 0, pulls: 0, files: 0 });
  useCodeStore.setState({ threads: [row("t1"), row("t2")] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a Code thread's freshness", () => {
  it("re-reads the file list once, 750 ms after the disk starts changing", async () => {
    watch("t1");
    await settle(0);
    expect(reads.files).toBe(1);

    changes("t1").send(
      { type: "changes", version: 1 },
      { type: "changes", version: 2 },
      { type: "changes", version: 3 },
    );
    await settle(749);
    expect(reads.files).toBe(1);
    await settle(1);
    expect(reads.files).toBe(2);
    await settle(2000);
    expect(reads.files).toBe(2);
  });

  it("re-reads the pull request view as soon as a turn ends, and the files once they settle", async () => {
    watch("t1", false);
    await settle(0);
    expect(reads).toEqual({ files: 1, pulls: 1 });

    act(() => useCodeStore.getState().patch("t1", { working: false, cursor: 2 }));
    await settle(0);
    expect(reads).toEqual({ files: 1, pulls: 2 });
    await settle(750);
    expect(reads).toEqual({ files: 2, pulls: 2 });
  });

  it("follows the row of a thread the list does not hold, as the workspace reads it", async () => {
    const api = fakeApi();
    api.get("/code/threads/:id", () => ({ thread: row("t9") }));
    const { result } = watch("t9", false);
    await settle(0);
    await vi.waitFor(() => expect(api.sent("GET", "/code/threads/t9")).toHaveLength(1));
    await settle(0);
    const before = reads.pulls;

    act(() =>
      result.current.client.setQueryData(
        codeKeys.thread("t9"),
        row("t9", { working: false, cursor: 2 }),
      ),
    );
    await settle(0);
    expect(reads.pulls).toBe(before + 1);
  });

  it("does not re-read anything when you switch to another thread", async () => {
    const { rerender } = watch("t1", false);
    await settle(0);
    rerender({ id: "t2" });
    await settle(2000);
    expect(reads).toEqual({ files: 2, pulls: 2 });
  });

  it("re-reads the changes, checkpoints and pull request at once after the thread's own write", async () => {
    const { result } = renderHook(() => useWriting("t1"), { wrapper: AppQueryProvider });
    await settle(0);
    expect(wrote).toEqual({ reviewFiles: 1, checkpoints: 1, pulls: 1, files: 1 });

    await act(() => result.current());

    expect(wrote).toEqual({ reviewFiles: 2, checkpoints: 2, pulls: 2, files: 1 });
  });
});
