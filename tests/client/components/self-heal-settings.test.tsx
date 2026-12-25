/**
 * @vitest-environment jsdom
 *
 * Settings → Self-heal: the errors the app caught, what became of each, and
 * the owner's decisions.
 */
import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui/provider";
import { SettingsPage } from "@/pages/settings/SettingsPage";
import type { Problem, SelfHeal } from "../../../apps/web/src/core-plugins/self-heal/contract";
import { fakeApi } from "../fakes/api";
import { signedInAs } from "../fakes/viewer";
import { AppQueryProvider } from "../query-provider";

let api: ReturnType<typeof fakeApi>;

const problem = (overrides: Partial<Problem>): Problem => ({
  id: "p1",
  title: "Web search call was refused",
  message: "tool call validation failed",
  place: null,
  state: "unsure",
  reason: "The evidence does not settle it.",
  setting: null,
  byOwner: false,
  count: 3,
  firstSeenAt: "2026-12-21T09:00:00.000Z",
  lastSeenAt: "2026-12-21T10:00:00.000Z",
  fix: null,
  seenIn: [{ label: "Open chat", path: "/chats/b1" }],
  ...overrides,
});

const data = (problems: Problem[]): SelfHeal => ({
  settings: {
    enabled: true,
    intervalMinutes: 30,
    sendFixes: true,
    mergeFixes: true,
    fixesPerDay: 3,
    repo: "acme/agents",
  },
  t3codeReady: true,
  lastRunAt: null,
  modelMissed: 0,
  ignored: 12,
  problems,
});

function mount(problems: Problem[]) {
  signedInAs(api, "owner");
  api.get("/self-heal", () => data(problems));
  api.get("/t3code", () => ({ baseUrl: null }));
  render(
    <AppQueryProvider>
      <GrootUIProvider>
        <MemoryRouter initialEntries={["/settings/self-heal"]}>
          <Routes>
            <Route path="/settings/*" element={<SettingsPage />} />
          </Routes>
        </MemoryRouter>
      </GrootUIProvider>
    </AppQueryProvider>,
  );
}

beforeEach(() => {
  api = fakeApi();
});

describe("Settings, Self-heal", () => {
  it("puts what needs the owner first and tucks away what does not", async () => {
    mount([
      problem({}),
      problem({ id: "p2", title: "Name was missing", state: "expected" }),
      problem({ id: "p3", title: "Key ran out", state: "setup", setting: "Enter a new key." }),
    ]);
    const needs = await screen.findByRole("region", { name: "Needs you" });
    expect(within(needs).getAllByRole("article")).toHaveLength(2);
    expect(within(needs).getByText("Enter a new key.")).toBeTruthy();
    expect(within(needs).getAllByRole("link", { name: "Open chat" })[0]!.getAttribute("href")).toBe(
      "/chats/b1",
    );
    expect(screen.getByText("Nothing to do (1)")).toBeTruthy();
  });

  it("sends the owner's answer on a fix", async () => {
    let sent: unknown;
    api.post("/self-heal/fixes/f1/reply", (request) => {
      sent = request.body;
      return data([]);
    });
    mount([
      problem({
        state: "fixing",
        fix: {
          id: "f1",
          status: "needs_user",
          summary: null,
          question: "Drop the old column?",
          threads: [],
          pullRequests: [],
          sentAt: "2026-12-21T10:00:00.000Z",
        },
      }),
    ]);
    const needs = await screen.findByRole("region", { name: "Needs you" });
    expect(within(needs).getByText("Drop the old column?")).toBeTruthy();
    await userEvent.type(within(needs).getByRole("textbox"), "Yes{Enter}");
    await waitFor(() => expect(sent).toEqual({ text: "Yes" }));
    expect(await screen.findByText("No errors caught yet.")).toBeTruthy();
  });

  it("turns merging off", async () => {
    let sent: unknown;
    api.put("/self-heal", (request) => {
      sent = request.body;
      return data([]);
    });
    mount([]);
    await userEvent.click(await screen.findByRole("switch", { name: "Merge small fixes" }));
    await waitFor(() => expect(sent).toMatchObject({ mergeFixes: false, repo: "acme/agents" }));
  });
});
