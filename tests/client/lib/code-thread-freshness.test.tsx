import { act, renderHook } from "@testing-library/react";
import { useQuery } from "@tanstack/react-query";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { codeKeys } from "@/lib/code/keys";
import { useThreadWrote } from "@/lib/code/use-thread-freshness";
import { AppQueryProvider } from "../query-provider";

const wrote = { reviewFiles: 0, checkpoints: 0, pulls: 0, other: 0 };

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
  useQuery({ queryKey: codeKeys.reviewFiles("t2", "base"), queryFn: () => ++wrote.other });
  return useThreadWrote(threadId);
}

beforeEach(() => {
  Object.assign(wrote, { reviewFiles: 0, checkpoints: 0, pulls: 0, other: 0 });
});

describe("a Code thread's own write", () => {
  it("re-reads the changes, checkpoints and pull request of that thread only", async () => {
    const { result } = renderHook(() => useWriting("t1"), { wrapper: AppQueryProvider });
    await act(async () => {});
    expect(wrote).toEqual({ reviewFiles: 1, checkpoints: 1, pulls: 1, other: 1 });

    await act(() => result.current());

    expect(wrote).toEqual({ reviewFiles: 2, checkpoints: 2, pulls: 2, other: 1 });
  });
});
