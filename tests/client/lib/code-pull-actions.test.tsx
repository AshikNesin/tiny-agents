import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { toast } from "sonner";
import { usePullActions, useThreadPulls } from "@/lib/code/use-thread-pulls";
import type { ThreadPullsView } from "../../../apps/web/src/shared/api/pulls";
import { ApiFailure, fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), message: vi.fn() }),
}));

const THREAD = "/code/threads/demo%3Aa";

const cached: ThreadPullsView = {
  project: null,
  branch: "ta/fix",
  active: null,
  earlier: [{ number: 7, url: "https://x/7", title: "Old fix", state: "closed" }],
  ahead: 2,
  uncommitted: 0,
  landed: null,
};

let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  vi.mocked(toast.error).mockClear();
  api = fakeApi();
  api.get(`${THREAD}/pr`, () => cached);
});

const both = () =>
  renderHook(() => ({ pulls: useThreadPulls("demo:a"), actions: usePullActions("demo:a") }), {
    wrapper: AppQueryProvider,
  });

describe("usePullActions", () => {
  it("a failed merge toasts the server's reason and keeps the PR view it had", async () => {
    api.post(`${THREAD}/pr/merge`, () => {
      throw new ApiFailure(409, "Pull request is not mergeable");
    });
    const { result } = both();
    await waitFor(() => expect(result.current.pulls.view).toEqual(cached));

    act(() => result.current.actions.merge(12, "squash"));

    await waitFor(() =>
      expect(vi.mocked(toast.error)).toHaveBeenCalledWith("Pull request is not mergeable"),
    );
    expect(result.current.actions.busy).toBeNull();
    expect(result.current.pulls.view).toEqual(cached);
    expect(api.sent("POST", `${THREAD}/pr/merge`).map((request) => request.body)).toEqual([
      { method: "squash" },
    ]);
  });

  it("a verb is busy under its own name while it runs, in every hook for the thread", async () => {
    let finish: (view: ThreadPullsView) => void = () => undefined;
    api.post(
      `${THREAD}/push-base`,
      () => new Promise<ThreadPullsView>((resolve) => (finish = resolve)),
    );
    const { result } = renderHook(
      () => ({
        pulls: useThreadPulls("demo:a"),
        actions: usePullActions("demo:a"),
        panel: usePullActions("demo:a"),
        elsewhere: usePullActions("demo:b"),
      }),
      { wrapper: AppQueryProvider },
    );
    await waitFor(() => expect(result.current.pulls.view).toEqual(cached));

    act(() => result.current.actions.pushBase("main"));

    await waitFor(() => expect(result.current.panel.busy).toBe("pushBase"));
    expect(result.current.actions.busy).toBe("pushBase");
    expect(result.current.elsewhere.busy).toBeNull();
    await act(async () => finish({ ...cached, landed: "github" }));
    await waitFor(() => expect(result.current.pulls.view?.landed).toBe("github"));
    expect(result.current.actions.busy).toBeNull();
  });
});
