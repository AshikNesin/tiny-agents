import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui";
import { AddConnectionDialog } from "@/components/connections/AddConnectionDialog";
import { StepUpProvider } from "@/components/vault/StepUp";
import { vaultApi } from "@/lib/vault-api";
import { TaskEditor } from "@/pages/tasks/TaskEditor";
import { NewVaultItem } from "@/pages/vault/NewVaultItem";
import type { Task } from "../../../apps/web/src/shared/api/tasks";
import type { StepUpToken } from "../../../apps/web/src/shared/api/vault";
import { FIXED_NOW } from "../../test-clock";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

let api: ReturnType<typeof fakeApi>;

const STEP_UP: StepUpToken = {
  token: "step-up-token",
  expiresAt: Date.parse(FIXED_NOW) + 10 * 60_000,
};

const task: Task = {
  id: "t1",
  title: "Water the plants",
  description: "",
  status: "todo",
  priority: "medium",
  dueAt: null,
  completedAt: null,
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
  bot: null,
  conversationId: null,
  origin: "you",
  state: "todo",
  result: null,
  trouble: null,
  waitingFor: null,
  closeProposed: false,
  waits: { approvals: 0, questions: 0 },
  code: [],
};

function wrap(children: React.ReactNode) {
  return render(
    <AppQueryProvider>
      <GrootUIProvider>
        <StepUpProvider>{children}</StepUpProvider>
      </GrootUIProvider>
    </AppQueryProvider>,
  );
}

beforeEach(async () => {
  api = fakeApi();
  api.post("/vault/step-up", () => STEP_UP);
  await vaultApi.confirmWithPassword("correct horse");
});

describe("forms submit from the keyboard", () => {
  it("saves a task with Enter in its title", async () => {
    api.patch("/tasks/:id", (): Task => ({ ...task, title: "Water the ferns" }));
    let saved = false;
    const user = userEvent.setup();
    wrap(
      <TaskEditor
        task={task}
        onClose={() => {}}
        onSaved={() => {
          saved = true;
        }}
        onDelete={() => {}}
      />,
    );
    const title = await screen.findByLabelText("Title");
    await user.clear(title);
    await user.type(title, "Water the ferns{Enter}");
    await waitFor(() => expect(saved).toBe(true));
    expect(api.sent("PATCH", "/tasks/t1").map((request) => request.body)).toEqual([
      expect.objectContaining({ title: "Water the ferns" }),
    ]);
  });

  it("saves a task with Cmd+Enter in its notes", async () => {
    api.patch("/tasks/:id", (): Task => task);
    const user = userEvent.setup();
    wrap(<TaskEditor task={task} onClose={() => {}} onSaved={() => {}} onDelete={() => {}} />);
    await user.type(await screen.findByLabelText("Notes"), "Twice a week");
    await user.keyboard("{Meta>}{Enter}{/Meta}");
    await waitFor(() =>
      expect(api.sent("PATCH", "/tasks/t1").map((request) => request.body)).toEqual([
        expect.objectContaining({ description: "Twice a week" }),
      ]),
    );
  });

  it("adds a connection with Enter in its URL, and shows what is missing first", async () => {
    api.post("/connections", (request) => ({ id: "c1", ...(request.body as object) }));
    const user = userEvent.setup();
    wrap(<AddConnectionDialog open onOpenChange={() => {}} onCreated={() => {}} />);
    await user.type(await screen.findByLabelText("URL"), "https://mcp.example.com/mcp{Enter}");
    expect(await screen.findByText("Enter a name")).toBeInTheDocument();
    expect(api.sent("POST", "/connections")).toEqual([]);

    await user.type(screen.getByLabelText("Name"), "Example{Enter}");
    await waitFor(() =>
      expect(api.sent("POST", "/connections").map((request) => request.body)).toEqual([
        { name: "Example", url: "https://mcp.example.com/mcp", authType: "none" },
      ]),
    );
  });

  it("focuses a new vault item's name and saves it with Enter", async () => {
    api.post("/vault/items", (request) => ({
      ...(request.body as object),
      handle: "github",
    }));
    api.get("/vault/items/:handle", () => ({ handle: "github" }));
    const user = userEvent.setup();
    wrap(
      <MemoryRouter initialEntries={["/vault/new"]}>
        <Routes>
          <Route path="/vault/new" element={<NewVaultItem kind="login" />} />
          <Route path="/vault/items/:handle" element={<p>Item page</p>} />
        </Routes>
      </MemoryRouter>,
    );
    const name = await screen.findByLabelText("Name");
    expect(name).toHaveFocus();
    await user.keyboard("GitHub{Enter}");
    expect(await screen.findByText("Item page")).toBeInTheDocument();
    expect(api.sent("POST", "/vault/items").map((request) => request.body)).toEqual([
      expect.objectContaining({ kind: "login", title: "GitHub" }),
    ]);
  });
});
