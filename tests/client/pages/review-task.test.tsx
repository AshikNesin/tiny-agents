import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ReviewTask } from "@/pages/tasks/ReviewTask";
import type { PullReviewView } from "../../../apps/web/src/shared/api/reviews";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";
import { signedInAs } from "../fakes/viewer";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

let api: ReturnType<typeof fakeApi>;

const review = (fields: Partial<PullReviewView> = {}): PullReviewView => ({
  id: "r1",
  key: "acme/site#12",
  projectId: "p1",
  repo: "acme/site",
  number: 12,
  url: "https://github.com/acme/site/pull/12",
  title: "Fix the checkout total",
  author: "priya",
  headRef: "fix",
  baseRef: "main",
  headSha: "abc",
  fromFork: false,
  mine: false,
  reviewedSha: "abc",
  threadId: null,
  codingThreadId: null,
  worktreeThreadId: null,
  assistant: null,
  archived: false,
  updatedAt: "2026-10-01T00:00:00.000Z",
  brief: "Rounds the total once, at the end.",
  reviewing: false,
  findings: [
    {
      id: "f1",
      severity: "bug",
      title: "Tax is added twice",
      body: "The tax line runs before and after the discount.",
      path: "src/cart/total.ts",
      line: 40,
      state: "open",
    },
    {
      id: "f2",
      severity: "nit",
      title: "Name the rounding mode",
      body: "Say which way it rounds.",
      path: "src/cart/round.ts",
      line: 7,
      state: "open",
    },
  ],
  ...fields,
});

function mount() {
  return render(
    <AppQueryProvider>
      <MemoryRouter initialEntries={["/reviews/r1"]}>
        <Routes>
          <Route path="/reviews/:reviewId" element={<ReviewTask />} />
          <Route path="/tasks" element={<p>Home page</p>} />
        </Routes>
      </MemoryRouter>
    </AppQueryProvider>,
  );
}

const submitted = () => api.sent("POST", "/code/reviews/r1/submit").map((request) => request.body);

beforeEach(() => {
  api = fakeApi();
  signedInAs(api, "owner");
  api.get("/code/reviews/r1", () => review());
  api.post("/code/reviews/r1/submit", () => ({
    url: "https://github.com/acme/site/pull/12",
    comments: 0,
  }));
  api.post("/code/reviews/r1/archive", () => ({ archived: true }));
});

describe("a pull request's review page", () => {
  it("shows the pull request, its brief and its findings, with a link to GitHub", async () => {
    mount();

    expect(
      await screen.findByRole("heading", { level: 1, name: "Fix the checkout total" }),
    ).toBeInTheDocument();
    expect(screen.getByText("acme/site#12 by priya")).toBeInTheDocument();
    expect(screen.getByText("Rounds the total once, at the end.")).toBeInTheDocument();
    const findings = screen.getAllByTestId("code-finding").map((row) => row.textContent);
    expect(findings).toEqual([
      expect.stringContaining("Tax is added twice"),
      expect.stringContaining("Name the rounding mode"),
    ]);
    expect(screen.getByRole("link", { name: /Open on GitHub/ })).toHaveAttribute(
      "href",
      "https://github.com/acme/site/pull/12",
    );
  });

  it("adds a finding to your review", async () => {
    api.post("/code/reviews/r1/findings/:finding", () => []);
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: /Tax is added twice/ }));
    await user.click(screen.getByRole("button", { name: "Add to my review" }));

    await waitFor(() =>
      expect(api.sent("POST", "/code/reviews/r1/findings/f1").map((r) => r.body)).toEqual([
        { action: "add" },
      ]),
    );
  });

  it("approves on GitHub and goes back to Home", async () => {
    const user = userEvent.setup();
    mount();

    await user.click(
      await screen.findByRole("button", { name: 'Approve "Fix the checkout total"' }),
    );

    expect(await screen.findByText("Home page")).toBeInTheDocument();
    expect(submitted()).toEqual([{ event: "APPROVE" }]);
    expect(api.sent("POST", "/code/reviews/r1/archive")).toHaveLength(1);
  });

  it("requests changes with what to change", async () => {
    const user = userEvent.setup();
    mount();

    await user.click(
      await screen.findByRole("button", { name: 'Request changes on "Fix the checkout total"' }),
    );
    const dialog = await screen.findByRole("dialog");
    const send = within(dialog).getByRole("button", { name: "Request changes" });
    expect(send).toBeDisabled();
    await user.type(
      within(dialog).getByRole("textbox", { name: "What to change" }),
      "Add tax once",
    );
    await user.click(send);

    expect(await screen.findByText("Home page")).toBeInTheDocument();
    expect(submitted()).toEqual([{ event: "REQUEST_CHANGES", body: "Add tax once" }]);
  });

  it("has no Approve or Request changes on your own pull request", async () => {
    api.get("/code/reviews/r1", () => review({ mine: true }));
    mount();

    expect(
      await screen.findByRole("heading", { level: 1, name: "Fix the checkout total" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Request changes/ })).toBeNull();
  });
});
