/**
 * @vitest-environment jsdom
 *
 * A pull request review's lifecycle, owned by `lib/code/reviews.ts`: deciding
 * a finding re-reads the review and its GitHub comments, updating to a new
 * head re-reads the conversations, and closing a review from its page takes
 * it out of the review list. The network is the boundary: fetch is stubbed.
 */
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { usePullReview, useReviewThreads } from "@/lib/code/reviews";
import { PullReview } from "@/pages/code/PullReview";
import { ReviewList } from "@/pages/code/ReviewList";
import type { PullReviewView } from "../../../apps/web/src/shared/api/reviews";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

const REVIEW: PullReviewView = {
  id: "rv1",
  key: "review:rv1",
  projectId: "p1",
  repo: "acme/api",
  number: 482,
  url: "https://github.com/acme/api/pull/482",
  title: "Retry webhooks",
  author: "maria",
  headRef: "retry-webhooks",
  baseRef: "main",
  headSha: "head1",
  fromFork: false,
  mine: false,
  reviewedSha: null,
  threadId: null,
  codingThreadId: null,
  worktreeThreadId: null,
  assistant: null,
  archived: false,
  brief: null,
  reviewing: false,
  findings: [
    {
      id: "f1",
      severity: "bug",
      title: "Retries forever",
      body: "No cap on attempts.",
      path: "src/retry.ts",
      line: 12,
      state: "open",
    },
  ],
  updatedAt: "2026-11-17T00:00:00.000Z",
};

function reviewServer() {
  const api = fakeApi();
  api.get("/code/reviews/rv1", () => REVIEW);
  api.get("/code/reviews/rv1/threads", () => ({ headSha: "head1", threads: [] }));
  api.get("/code/threads/:id/review/drafts", () => []);
  return api;
}

function useReviewPage() {
  const page = usePullReview("rv1");
  useReviewThreads("rv1");
  return page;
}

const watchReview = async () => {
  const hook = renderHook(useReviewPage, { wrapper: AppQueryProvider });
  await waitFor(() => expect(hook.result.current.review?.id).toBe("rv1"));
  return hook;
};

describe("a pull request review's lifecycle", () => {
  it("re-reads the review and its GitHub comments after a finding is added", async () => {
    const api = reviewServer();
    api.post("/code/reviews/rv1/findings/f1", () => ({ ...REVIEW, findings: [] }));
    const { result } = await watchReview();
    expect(api.sent("GET", "/code/reviews/rv1")).toHaveLength(1);

    act(() => result.current.decide(REVIEW.findings[0], "add"));

    await waitFor(() => expect(result.current.deciding).toBe(false));
    expect(api.sent("POST", "/code/reviews/rv1/findings/f1")[0]?.body).toEqual({ action: "add" });
    expect(api.sent("GET", "/code/reviews/rv1")).toHaveLength(2);
    const github = api.requests.filter(
      (request) =>
        request.path.endsWith("/review/drafts") &&
        request.params.id === "review:rv1" &&
        request.query.get("target") === "github",
    );
    expect(github).toHaveLength(1);
  });

  it("re-reads the conversations when the review moves to the PR's new head", async () => {
    const api = reviewServer();
    api.post("/code/reviews", () => ({ ...REVIEW, headSha: "head2" }));
    const { result } = await watchReview();
    await waitFor(() => expect(api.sent("GET", "/code/reviews/rv1/threads")).toHaveLength(1));

    await act(() => result.current.update());

    expect(api.sent("POST", "/code/reviews")[0]?.body).toEqual({ pr: REVIEW.url });
    expect(result.current.review?.headSha).toBe("head2");
    await waitFor(() => expect(api.sent("GET", "/code/reviews/rv1/threads")).toHaveLength(2));
  });

  it("takes a review closed from its page out of the review list", async () => {
    const user = userEvent.setup();
    const api = reviewServer();
    api.get("/code/reviews", () => [REVIEW]);
    api.get("/code/reviews/inbox", () => []);
    api.get("/code/reviews/settings", () => ({
      direct: false,
      repos: "all",
      drafts: true,
      bots: true,
      mute: [],
      limit: 10,
    }));
    api.get("/code/threads/:id/review/files", () => []);
    api.post("/code/reviews/rv1/archive", () => ({ archived: true }));
    render(
      <AppQueryProvider>
        <ConfirmProvider>
          <MemoryRouter initialEntries={["/code/reviews/rv1"]}>
            <ReviewList adding={false} onAdding={() => undefined} />
            <Routes>
              <Route
                path="/code/reviews/:id"
                element={<PullReview reviewId="rv1" harnesses={[]} />}
              />
              <Route path="/code" element={<p>Thread list</p>} />
            </Routes>
          </MemoryRouter>
        </ConfirmProvider>
      </AppQueryProvider>,
    );
    const reviews = await screen.findByRole("region", { name: "Reviews" });
    await waitFor(() => expect(reviews).toHaveTextContent("Retry webhooks"));

    await user.click(screen.getByRole("button", { name: "Close review" }));

    expect(await screen.findByText("Thread list")).toBeInTheDocument();
    expect(api.sent("POST", "/code/reviews/rv1/archive")).toHaveLength(1);
    expect(reviews).not.toHaveTextContent("Retry webhooks");
    expect(api.sent("GET", "/code/reviews")).toHaveLength(1);
  });
});
