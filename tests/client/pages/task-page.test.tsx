import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui";
import { TaskPage } from "@/pages/tasks/TaskPage";
import { useBotsStore } from "@/store/bots";
import { useCodeStore } from "@/store/code";
import type { BotListEntry } from "../../../apps/web/src/shared/api/bots";
import type { Task, TaskThread } from "../../../apps/web/src/shared/api/tasks";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

let api: ReturnType<typeof fakeApi>;

function handed(overrides: Partial<Task> = {}): Task {
  return {
    id: "t9",
    title: "Book my flight",
    description: "",
    status: "in_progress",
    priority: "medium",
    dueAt: null,
    completedAt: null,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    bot: { id: "b1", name: "Travel" },
    conversationId: "7",
    origin: "you",
    state: "working",
    result: null,
    trouble: null,
    waitingFor: null,
    closeProposed: false,
    codeEngine: "auto",
    waits: { approvals: 0, questions: 0 },
    code: [],
    ...overrides,
  };
}

function bot(id: string, name: string): BotListEntry {
  return {
    id,
    conversationId: id,
    name,
    description: "",
    modelId: "m",
    lastMessagePreview: null,
    lastActivityAt: "2026-10-01T00:00:00.000Z",
    lastReadAt: null,
    unread: false,
    replying: false,
    approvals: 0,
    questions: 0,
    pinnedAt: null,
    projectId: null,
  };
}

const threadIs = (thread: TaskThread) => api.get("/tasks/:id/thread", () => thread);

function mount(path = "/tasks/t9") {
  return render(
    <AppQueryProvider>
      <MemoryRouter initialEntries={[path]}>
        <GrootUIProvider>
          <Routes>
            <Route path="/tasks" element={<p>home</p>} />
            <Route path="/tasks/:id" element={<TaskPage />} />
          </Routes>
        </GrootUIProvider>
      </MemoryRouter>
    </AppQueryProvider>,
  );
}

describe("a task's page", () => {
  beforeEach(() => {
    api = fakeApi();
    api.get("/capabilities", () => ({
      capabilities: [{ name: "Web", tools: [{ name: "web_search", label: "Searched the web" }] }],
    }));
    useBotsStore.setState({ bots: [] });
    useCodeStore.setState({ threads: null });
  });

  it("answers a bot's approval on the task, with the steps the bot took", async () => {
    api.get("/tasks", () => [
      handed({ state: "needs_you", waits: { approvals: 1, questions: 0 } }),
    ]);
    threadIs({
      messages: [
        { id: "m1", role: "user", text: "Book my flight", createdAt: 1, failed: false, tools: [] },
        {
          id: "m2",
          role: "assistant",
          text: "I found a fare.",
          createdAt: 2,
          failed: false,
          tools: ["web_search"],
        },
      ],
      waits: [{ kind: "approval", taskId: 4, tool: "pay_invoice", preview: '{"amount":120}' }],
      busy: true,
    });
    api.post("/tasks/:id/approvals/:taskId", () => ({ decided: "approved" }));
    const user = userEvent.setup();
    mount();

    const card = await screen.findByRole("group", { name: "Travel asks to use pay_invoice" });
    expect(screen.getByText("I found a fare.")).toBeInTheDocument();
    expect(await screen.findByText("Searched the web")).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Approve" }));

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/approvals/4").map((request) => request.body)).toEqual([
        { decision: "approved" },
      ]),
    );
  });

  it("sends a reply on the task's own thread", async () => {
    api.get("/tasks", () => [handed({ state: "review", result: "Booked the 9am" })]);
    threadIs({ messages: [], waits: [], busy: false });
    api.post("/tasks/:id/reply", () => handed());
    const user = userEvent.setup();
    mount();

    await user.type(await screen.findByLabelText("Reply on this task"), "Make it the 11am{Enter}");

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/reply").map((request) => request.body)).toEqual([
        { text: "Make it the 11am" },
      ]),
    );
  });

  it("gives each code run the task started its own tab beside the thread", async () => {
    api.get("/tasks", () => [
      handed({
        code: [{ threadId: "t3code:42", title: "Rework billing", running: true, attention: null }],
      }),
    ]);
    threadIs({ messages: [], waits: [], busy: false });
    mount();

    const parts = await screen.findByRole("tablist", { name: "Parts of this task" });
    expect(
      within(parts)
        .getAllByRole("tab")
        .map((tab) => [tab.textContent, tab.getAttribute("aria-selected")]),
    ).toEqual([
      ["Thread", "true"],
      ["Rework billingRunning", "false"],
    ]);
  });

  it("says where the task came from and marks a code run that waits on you", async () => {
    api.get("/tasks", () => [
      handed({
        origin: "suggestion",
        state: "needs_you",
        code: [
          {
            threadId: "t3code:42",
            title: "Rework billing",
            running: true,
            attention: "Approve running the migration?",
          },
        ],
      }),
    ]);
    threadIs({ messages: [], waits: [], busy: false });
    mount();

    expect(await screen.findByText("Suggested by Travel")).toBeInTheDocument();
    const parts = screen.getByRole("tablist", { name: "Parts of this task" });
    expect(within(parts).getAllByRole("tab")[1]).toHaveTextContent("Rework billingNeeds you");
  });

  it("moves the task to another bot", async () => {
    api.get("/tasks", () => [handed({ state: "review", result: "Booked the 9am" })]);
    threadIs({ messages: [], waits: [], busy: false });
    api.post("/tasks/:id/move", () => handed({ bot: { id: "b2", name: "Money" } }));
    useBotsStore.setState({ bots: [bot("b1", "Travel"), bot("b2", "Money")] });
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("combobox", { name: "Move to another bot" }));
    expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual([
      "Money",
    ]);
    await user.click(await screen.findByRole("option", { name: "Money" }));

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/move").map((request) => request.body)).toEqual([
        { botId: "b2" },
      ]),
    );
    expect(await screen.findByText("Moved to Money")).toBeInTheDocument();
  });

  it("lets the owner say where code for this task runs", async () => {
    api.get("/tasks", () => [handed()]);
    threadIs({ messages: [], waits: [], busy: true });
    api.patch("/tasks/:id", () => handed({ codeEngine: "t3" }));
    const user = userEvent.setup();
    mount();

    const engine = await screen.findByRole("combobox", { name: "Where code runs" });
    expect(engine).toHaveTextContent("Code: bot picks");
    await user.click(engine);
    expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual([
      "Code: bot picks",
      "Code: here",
      "Code: T3 Code",
    ]);
    await user.click(await screen.findByRole("option", { name: "Code: T3 Code" }));

    await waitFor(() =>
      expect(api.sent("PATCH", "/tasks/t9").map((request) => request.body)).toEqual([
        { codeEngine: "t3" },
      ]),
    );
  });

  it("lets the owner tell the bot what to do about a task that went wrong before it ran", async () => {
    api.get("/tasks", () => [
      handed({
        title: 'Routine "Backups" went wrong',
        conversationId: null,
        origin: "schedule",
        state: "needs_you",
        trouble: "The disk is full.",
      }),
    ]);
    threadIs({ messages: [], waits: [], busy: false });
    api.post("/tasks/:id/reply", () => handed());
    const user = userEvent.setup();
    mount();

    expect(await screen.findByRole("alert")).toHaveTextContent("The disk is full.");
    const box = await screen.findByLabelText("Reply on this task");
    expect(box).toHaveAttribute("placeholder", "Tell Travel what to do about it");
    await user.type(box, "Clear old snapshots{Enter}");

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/reply").map((request) => request.body)).toEqual([
        { text: "Clear old snapshots" },
      ]),
    );
  });

  it("gives a watch a webhook URL that makes it look at once", async () => {
    api.get("/tasks", () => [handed({ origin: "watch", state: "waiting" })]);
    threadIs({ messages: [], waits: [], busy: false });
    api.post("/tasks/:id/hook", () => ({ url: "https://app.test/api/v1/watches/hooks/abc" }));
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "Make a webhook URL" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("textbox", { name: "Webhook URL" })).toHaveValue(
      "https://app.test/api/v1/watches/hooks/abc",
    );
    expect(api.sent("POST", "/tasks/t9/hook")).toHaveLength(1);
  });

  it("offers no webhook on a task that is not a watch", async () => {
    api.get("/tasks", () => [handed()]);
    threadIs({ messages: [], waits: [], busy: false });
    mount();

    await screen.findByRole("combobox", { name: "Where code runs" });
    expect(screen.queryByRole("button", { name: "Make a webhook URL" })).toBeNull();
  });

  it("marks the task done and goes back to Home", async () => {
    api.get("/tasks", () => [handed({ state: "review", result: "Booked" })]);
    threadIs({ messages: [], waits: [], busy: false });
    api.patch("/tasks/:id", () => handed({ status: "done", state: "done" }));
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "Mark done" }));

    expect(await screen.findByText("home")).toBeInTheDocument();
    expect(api.sent("PATCH", "/tasks/t9").map((request) => request.body)).toEqual([
      { status: "done" },
    ]);
  });

  it("says so when the task no longer exists", async () => {
    api.get("/tasks", () => []);
    mount("/tasks/missing");

    expect(await screen.findByText("This task is gone")).toBeInTheDocument();
  });
});
