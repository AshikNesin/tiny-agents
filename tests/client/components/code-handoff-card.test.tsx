/**
 * @vitest-environment jsdom
 *
 * The chat card for work a bot handed to T3 Code: it loads the live hand-off
 * and shows its state, what it asks, its thread links and its pull requests.
 */
import React from "react";
import { act, render as renderBare, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { CodeHandoffCard } from "../../../apps/web/src/core-plugins/t3code/web/CodeHandoffCard";
import { ApiFailure, fakeApi } from "../fakes/api";
import { handoff, pull } from "../fakes/handoff";
import { AppQueryProvider } from "../query-provider";

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: AppQueryProvider });
const STARTED = { id: "h1", title: "Rework billing", repo: "acme/site" };

let api: ReturnType<typeof fakeApi>;

beforeEach(() => {
  api = fakeApi();
});

afterEach(() => {
  vi.useRealTimers();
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
        pullRequests: [
          pull("https://github.com/acme/site/pull/12", {
            state: "merged",
            ci: "green",
            headSha: "4f2a9c1e",
            claimedMerged: true,
          }),
        ],
        github: { state: "checked", checkedAt: 1_765_000_000_000, reason: null },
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
    expect(within(card).getByText("Merged · CI green")).toBeTruthy();
  });

  it("shows what GitHub says next to T3 Code's own words and the checks it reports", async () => {
    api.get("/t3code/handoffs/:id", () =>
      handoff("h1", {
        status: "needs_user",
        question: "CI is red on https://github.com/acme/site/pull/12",
        summary: "Billing reworked, all green.",
        pullRequests: [
          pull("https://github.com/acme/site/pull/12", {
            state: "open",
            ci: "red",
            headSha: "4f2a9c1e",
          }),
        ],
        checks: [
          { command: "pnpm test", passed: true },
          { command: "pnpm lint", passed: false },
        ],
        github: { state: "checked", checkedAt: 1_765_000_000_000, reason: null },
      }),
    );
    render(<CodeHandoffCard handoff={STARTED} />);

    const card = await screen.findByTestId("code-handoff");
    expect(await within(card).findByText("Open · CI red")).toBeTruthy();
    expect(
      within(card).getByText("CI is red on https://github.com/acme/site/pull/12"),
    ).toBeTruthy();
    expect(
      within(card).getByText("Checks T3 Code reports: pnpm test passed, pnpm lint failed"),
    ).toBeTruthy();
  });

  it("says the sandbox ran it, why, and that the checks are the app's own", async () => {
    api.get("/t3code/handoffs/:id", () =>
      handoff("h1", {
        status: "done",
        worker: "sandbox",
        workerNote: "T3 Code was unreachable",
        summary: "Billing reworked.",
        checks: [{ command: "pnpm run verify", passed: true }],
        pullRequests: [
          pull("https://github.com/acme/site/pull/12", { state: "open", ci: "green" }),
        ],
        github: { state: "checked", checkedAt: 1_765_000_000_000, reason: null },
      }),
    );
    render(<CodeHandoffCard handoff={STARTED} />);

    const card = await screen.findByTestId("code-handoff");
    expect(
      await within(card).findByText("Ran in the sandbox: T3 Code was unreachable"),
    ).toBeTruthy();
    expect(within(card).getByText("The sandbox run says: Billing reworked.")).toBeTruthy();
    expect(within(card).getByText("Checks tiny-agents ran: pnpm run verify passed")).toBeTruthy();
    expect(card.textContent).not.toContain("T3 Code says");
  });

  it("says CI was not checked, and why, when GitHub could not be read", async () => {
    api.get("/t3code/handoffs/:id", () =>
      handoff("h1", {
        status: "done",
        summary: "Billing reworked.",
        pullRequests: [pull("https://github.com/acme/site/pull/12", { claimedMerged: true })],
        github: {
          state: "unchecked",
          checkedAt: 1_765_000_000_000,
          reason: "no sandbox is set up to run gh",
        },
      }),
    );
    render(<CodeHandoffCard handoff={STARTED} />);

    const card = await screen.findByTestId("code-handoff");
    expect(
      await within(card).findByText("CI not checked: no sandbox is set up to run gh"),
    ).toBeTruthy();
    expect(within(card).getByText("Not checked")).toBeTruthy();
    expect(within(card).getByText("T3 Code says: Billing reworked.")).toBeTruthy();
    expect(card.textContent).not.toContain("CI green");
  });

  it("keeps reading a stopping hand-off until it shows stopped, with no stop button meanwhile", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] });
    let status: "stopping" | "stopped" = "stopping";
    api.get("/t3code/handoffs/:id", () => handoff("h1", { status }));
    render(<CodeHandoffCard handoff={STARTED} />);

    expect(await screen.findByText("Stopping")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Stop/ })).toBeNull();
    status = "stopped";
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(await screen.findByText("Stopped")).toBeTruthy();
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

  it("opens t3-thread links in T3 Code web and offers a secondary desktop app link", async () => {
    api.get("/t3code", () => ({
      ready: true,
      problem: null,
      detail: null,
      signedIn: true,
      tokenExpiresAt: null,
      renews: false,
      checkedAt: "2026-12-01T00:00:00.000Z",
      baseUrl: "https://t3.example.com",
    }));
    api.get("/t3code/handoffs/:id", () =>
      handoff("h1", {
        status: "done",
        threads: [
          {
            threadId: "mcp:launch:abc123",
            link: "[Billing tests](t3-thread://v2/env-1/mcp:launch:abc123)",
          },
        ],
      }),
    );
    render(<CodeHandoffCard handoff={STARTED} />);

    const webLink = await screen.findByRole("link", { name: "Billing tests" });
    await expect
      .poll(() => webLink.getAttribute("href"))
      .toBe("https://t3.example.com/env-1/mcp%3Alaunch%3Aabc123");
    expect(webLink.getAttribute("target")).toBe("_blank");
    expect(webLink.getAttribute("rel")).toBe("noreferrer");

    const appLink = screen.getByRole("link", { name: "Open in T3 Code app" });
    expect(appLink.getAttribute("href")).toBe("t3code://threads/env-1/mcp%3Alaunch%3Aabc123");
    expect(appLink.getAttribute("title")).toBe("Open in T3 Code app");
  });

  it("falls back to the desktop deep link when T3 Code baseUrl is not configured", async () => {
    api.get("/t3code", () => ({
      ready: false,
      problem: "not_set_up",
      detail: null,
      signedIn: false,
      tokenExpiresAt: null,
      renews: false,
      checkedAt: null,
      baseUrl: null,
    }));
    api.get("/t3code/handoffs/:id", () =>
      handoff("h1", {
        status: "done",
        threads: [
          {
            threadId: "mcp:launch:abc123",
            link: "[Billing tests](t3-thread://v2/env-1/mcp:launch:abc123)",
          },
        ],
      }),
    );
    render(<CodeHandoffCard handoff={STARTED} />);

    const link = await screen.findByRole("link", { name: "Billing tests" });
    expect(link.getAttribute("href")).toBe("t3code://threads/env-1/mcp%3Alaunch%3Aabc123");
    expect(link.getAttribute("target")).toBeNull();
    expect(screen.queryByRole("link", { name: "Open in T3 Code app" })).toBeNull();
  });
});
