/**
 * @vitest-environment jsdom
 *
 * The chat card for work a bot handed to T3 Code: it loads the live hand-off
 * and shows its state, what it asks, its thread links and its pull requests.
 */
import React from "react";
import { render as renderBare, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { CodeHandoffCard } from "@/components/CodeHandoffCard";
import { ApiFailure, fakeApi } from "../fakes/api";
import { handoff } from "../fakes/handoff";
import { AppQueryProvider } from "../query-provider";

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: AppQueryProvider });
const STARTED = { id: "h1", title: "Rework billing", repo: "acme/site" };

let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  api = fakeApi();
});

describe("CodeHandoffCard", () => {
  it("shows the fetched hand-off's status, thread links and pull request", async () => {
    api.get("/t3code/handoffs/:id", () =>
      handoff("h1", {
        title: "Rework billing",
        status: "done",
        threads: [
          { threadId: "th1", link: "https://t3.test/threads/th1" },
          { threadId: "th2", link: "[Billing tests](https://t3.test/threads/th2)" },
          { threadId: "th3", link: "thread th3 on the office Mac" },
        ],
        pullRequests: [{ url: "https://github.com/acme/site/pull/12", state: "merged" }],
      }),
    );
    render(<CodeHandoffCard handoff={STARTED} />);

    const card = screen.getByTestId("code-handoff");
    expect(await within(card).findByText("Done")).toBeTruthy();
    expect(card.textContent).toContain("T3 Code");
    expect(within(card).getByText("Rework billing")).toBeTruthy();
    expect(within(card).getByText("acme/site")).toBeTruthy();
    expect(api.sent("GET", "/t3code/handoffs/h1")).toHaveLength(1);

    const links = within(card)
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href"), link.getAttribute("target")]);
    expect(links).toEqual([
      ["https://t3.test/threads/th1", "https://t3.test/threads/th1", "_blank"],
      ["Billing tests", "https://t3.test/threads/th2", "_blank"],
      ["github.com/acme/site/pull/12", "https://github.com/acme/site/pull/12", "_blank"],
    ]);
    expect(within(card).getByText("thread th3 on the office Mac").closest("a")).toBeNull();
    expect(within(card).getByText("Merged")).toBeTruthy();
  });

  it("shows the question while the hand-off needs the owner", async () => {
    api.get("/t3code/handoffs/:id", () =>
      handoff("h1", { status: "needs_user", question: "Run the migration on staging first?" }),
    );
    render(<CodeHandoffCard handoff={STARTED} />);

    expect(await screen.findByText("Needs you")).toBeTruthy();
    expect(screen.getByText("Run the migration on staging first?")).toBeTruthy();
  });

  it("never links a thread whose link is not a web address", async () => {
    api.get("/t3code/handoffs/:id", () =>
      handoff("h1", {
        threads: [{ threadId: "th1", link: "[open](javascript:alert(1))" }],
      }),
    );
    render(<CodeHandoffCard handoff={STARTED} />);

    expect(await screen.findByText("[open](javascript:alert(1))")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("keeps the title it was started with when the hand-off is gone", async () => {
    api.get("/t3code/handoffs/:id", () => {
      throw new ApiFailure(404, "No such hand-off");
    });
    render(<CodeHandoffCard handoff={STARTED} />);

    await expect.poll(() => api.sent("GET", "/t3code/handoffs/h1").length).toBe(1);
    const card = screen.getByTestId("code-handoff");
    expect(within(card).getByText("Rework billing")).toBeTruthy();
    expect(within(card).getByText("acme/site")).toBeTruthy();
    expect(within(card).queryByRole("link")).toBeNull();
  });
});
