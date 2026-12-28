/**
 * @vitest-environment jsdom
 *
 * ⌘K finds the owner's tasks and artifacts by title, not only pages and bots.
 */
import React from "react";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { GrootUIProvider } from "@groot/ui/provider";
import { useCommandPaletteStore } from "@groot/shell/store/command-palette";
import { AppShell } from "@/components/shell/AppShell";
import { useBotsStore } from "@/store/bots";
import type { ArtifactListItem } from "../../../../apps/web/src/core-plugins/artifacts/contract";
import type { Task } from "../../../../apps/web/src/core-plugins/tasks/contract";
import { fakeApi } from "../../fakes/api";
import { signedInAs } from "../../fakes/viewer";
import { AppQueryProvider } from "../../query-provider";

const LISBON: Task = {
  id: "t-lisbon",
  title: "Plan a 4-day trip to Lisbon in March",
  description: "",
  status: "in_progress",
  priority: "medium",
  dueAt: null,
  completedAt: null,
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
  bot: { id: "travel", name: "Travel Planner" },
  conversationId: "task-lisbon",
  origin: "you",
  phase: "running",
  ask: { kind: "answer", since: "2026-10-01T00:00:00.000Z", summary: "4 questions" },
  unread: false,
  snoozedUntil: null,
  result: null,
  trouble: null,
  waitingFor: null,
  closeProposed: false,
  waits: { approvals: 0, questions: 4 },
  code: [],
};

const WEEK: ArtifactListItem = {
  id: "a-week",
  botId: "chief",
  botName: "Chief of Staff",
  slug: "art_week01",
  title: "Week at a glance",
  name: "week-at-a-glance.html",
  kind: "html",
  headSeq: 1,
  preview: "Week at a glance",
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
};

let api: ReturnType<typeof fakeApi>;

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{`${pathname}${search}`}</output>;
}

function renderShell(role: "owner" | "guest") {
  signedInAs(api, role);
  render(
    <GrootUIProvider>
      <ConfirmProvider>
        <MemoryRouter initialEntries={["/chats"]}>
          <Routes>
            <Route element={<AppShell />}>
              <Route path="*" element={<Where />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ConfirmProvider>
    </GrootUIProvider>,
    { wrapper: AppQueryProvider },
  );
}

beforeEach(() => {
  api = fakeApi();
  api.get("/bots", () => []);
  api.get("/code/status", () => ({ harnesses: [] }));
  api.get("/models", () => ({ models: [], defaultModelId: null }));
  api.get("/tasks", () => ({ tasks: [LISBON], asks: [], needsYou: 1 }));
  api.get("/artifacts", () => [WEEK]);
  useBotsStore.setState({ bots: [] });
});

afterEach(() => useCommandPaletteStore.setState({ open: false }));

const openPalette = async () => {
  await act(async () => useCommandPaletteStore.setState({ open: true }));
  return screen.findByPlaceholderText("Type a command or search…");
};

describe("tasks and artifacts in the command palette", () => {
  it("finds a task by part of its title and opens its page", async () => {
    const user = userEvent.setup();
    renderShell("owner");
    const input = await openPalette();
    await user.click(input);
    await user.paste("lis");

    const option = await within(await screen.findByRole("listbox")).findByRole("option", {
      name: /Plan a 4-day trip to Lisbon/,
    });
    expect(option).toHaveTextContent("Travel Planner · 4 questions");
    await user.click(option);
    expect(screen.getByTestId("where")).toHaveTextContent("/tasks/t-lisbon");
  });

  it("finds an artifact by its title and opens it on the Artifacts page", async () => {
    const user = userEvent.setup();
    renderShell("owner");
    const input = await openPalette();
    await user.click(input);
    await user.paste("glance");

    await user.click(
      await within(await screen.findByRole("listbox")).findByRole("option", {
        name: /Week at a glance/,
      }),
    );
    expect(screen.getByTestId("where")).toHaveTextContent("/artifacts?artifact=a-week");
  });

  it("loads neither list until the palette opens, and never for a guest", async () => {
    renderShell("guest");
    await screen.findByTestId("where");
    await openPalette();
    expect(api.sent("GET", "/tasks")).toHaveLength(0);
    expect(api.sent("GET", "/artifacts")).toHaveLength(0);
  });
});
