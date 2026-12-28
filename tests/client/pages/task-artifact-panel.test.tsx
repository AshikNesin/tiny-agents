import React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui/provider";
import { TaskPage } from "../../../apps/web/src/core-plugins/tasks/web/TaskPage";
import { useArtifactPanel } from "../../../apps/web/src/core-plugins/artifacts/web/store";
import { useBotsStore } from "@/store/bots";
import type {
  ArtifactDetail,
  ArtifactVersion,
} from "../../../apps/web/src/core-plugins/artifacts/contract";
import { taskThreads } from "../../../apps/web/src/core-plugins/tasks/web/task-threads";
import {
  taskStreams,
  type Task,
  type TaskThreadMessage,
} from "../../../apps/web/src/core-plugins/tasks/contract";
import { fakeApi } from "../fakes/api";
import { openingWith } from "../fakes/sse";
import { AppQueryProvider } from "../query-provider";

const at = "2026-10-01T00:00:00.000Z";

const TASK: Task = {
  id: "t9",
  title: "Compare vector databases",
  description: "",
  status: "in_progress",
  priority: "medium",
  dueAt: null,
  completedAt: null,
  createdAt: at,
  updatedAt: at,
  bot: { id: "b1", name: "Researcher" },
  conversationId: "7",
  origin: "you",
  phase: "reported",
  ask: null,
  unread: false,
  snoozedUntil: null,
  result: null,
  trouble: null,
  waitingFor: null,
  closeProposed: false,
  waits: { approvals: 0, questions: 0 },
  code: [],
};

const WROTE: TaskThreadMessage = {
  id: "m2",
  role: "assistant",
  text: "I saved the comparison as a doc.",
  status: "done",
  createdAt: 1,
  failed: false,
  tools: ["create_artifact"],
  toolCalls: [
    {
      id: "c1",
      name: "create_artifact",
      args: {},
      status: "done",
      artifact: {
        id: "art1",
        slug: "vector-db",
        title: "Vector DB comparison",
        kind: "markdown",
        seq: 2,
      },
    },
  ],
};

const DETAIL: ArtifactDetail = {
  id: "art1",
  botId: "b1",
  slug: "vector-db",
  title: "Vector DB comparison",
  name: "vector-db.md",
  kind: "markdown",
  language: null,
  headSeq: 2,
  createdAt: at,
  updatedAt: at,
  versions: [2, 1].map((seq) => ({
    seq,
    op: seq === 1 ? ("create" as const) : ("edit" as const),
    title: "Vector DB comparison",
    author: "bot" as const,
    createdAt: at,
  })),
};

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{`${pathname}${search}`}</output>;
}

function mount(path: string) {
  return render(
    <AppQueryProvider>
      <MemoryRouter initialEntries={["/tasks", path]} initialIndex={1}>
        <GrootUIProvider>
          <Routes>
            <Route path="/tasks" element={<p>home</p>} />
            <Route
              path="/tasks/:id"
              element={
                <>
                  <TaskPage />
                  <Where />
                </>
              }
            />
          </Routes>
        </GrootUIProvider>
      </MemoryRouter>
    </AppQueryProvider>,
  );
}

describe("an artifact opened from a task's thread", () => {
  beforeEach(() => {
    const api = fakeApi();
    api.get("/tasks", () => ({ tasks: [TASK], asks: [], needsYou: 0 }));
    taskThreads.drop(TASK.id);
    openingWith(
      taskStreams.thread,
      { id: TASK.id },
      {
        type: "snapshot",
        state: {
          messages: [
            {
              id: "m1",
              role: "user",
              text: "Compare pgvector and Qdrant",
              status: "done",
              createdAt: 1,
              failed: false,
              tools: [],
            },
            WROTE,
          ],
          busy: false,
          queued: [],
        },
      },
    );
    api.get("/capabilities", () => ({ capabilities: [] }));
    api.get("/bots/:id/tools", () => []);
    api.get("/skills", () => []);
    api.get("/bots/:id/artifacts/:artifactId", () => DETAIL);
    api.get("/bots/:id/artifacts/:artifactId/versions/:seq", ({ params }): ArtifactVersion => ({
      seq: Number(params.seq),
      op: "edit",
      title: "Vector DB comparison",
      content: Number(params.seq) === 2 ? "pgvector **wins** for now" : "First draft",
      createdAt: at,
    }));
    useBotsStore.setState({ bots: [], fullBots: {}, models: [], canAnswer: true });
  });

  afterEach(() => {
    cleanup();
    useArtifactPanel.setState({ open: null });
  });

  it("opens beside the thread, names itself in the URL, and closes back to the task", async () => {
    const user = userEvent.setup();
    mount("/tasks/t9");

    const card = await screen.findByTestId("artifact-card");
    await user.click(within(card).getByRole("button", { name: /open/i }));

    const panel = await screen.findByTestId("artifact-panel");
    expect(within(panel).getByRole("heading", { name: "Vector DB comparison" })).toBeTruthy();
    expect(await within(panel).findByText("wins")).toBeTruthy();
    expect(screen.getByText("I saved the comparison as a doc.")).toBeTruthy();
    expect(screen.getByTestId("where").textContent).toBe("/tasks/t9?artifact=art1&v=2");

    await user.click(within(panel).getByRole("button", { name: "Close artifact" }));

    expect(screen.queryByTestId("artifact-panel")).toBeNull();
    expect(screen.getByTestId("where").textContent).toBe("/tasks/t9");
    expect(screen.getByText("I saved the comparison as a doc.")).toBeTruthy();
  });

  it("reopens from a link, at the latest version when the link names none", async () => {
    mount("/tasks/t9?artifact=art1");

    const panel = await screen.findByTestId("artifact-panel");
    expect(await within(panel).findByText("wins")).toBeTruthy();
    expect(await screen.findByText("I saved the comparison as a doc.")).toBeTruthy();
  });
});
