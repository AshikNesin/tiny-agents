import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui";
import { Tasks } from "@/pages/tasks/Tasks";
import { useBotsStore } from "@/store/bots";
import { useCodeStore } from "@/store/code";
import type { BotListEntry } from "../../../apps/web/src/shared/api/bots";
import type {
  Task,
  TaskCreateBody,
  TaskHandOverBody,
  TaskThread,
} from "../../../apps/web/src/shared/api/tasks";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

let api: ReturnType<typeof fakeApi>;

function task(overrides: Partial<Task>): Task {
  return {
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
    waits: { approvals: 0, questions: 0 },
    code: [],
    ...overrides,
  };
}

const handed = (overrides: Partial<Task>): Task =>
  task({
    id: "t9",
    title: "Book my flight",
    status: "in_progress",
    bot: { id: "b1", name: "Travel" },
    conversationId: "7",
    state: "working",
    ...overrides,
  });

function bot(id: string, name: string, overrides: Partial<BotListEntry> = {}): BotListEntry {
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
    ...overrides,
  };
}

const tasksAre = (tasks: Task[]) => api.get("/tasks", () => tasks);
const threadIs = (thread: TaskThread) => api.get("/tasks/:id/thread", () => thread);

function mount() {
  return render(
    <AppQueryProvider>
      <MemoryRouter>
        <GrootUIProvider>
          <Tasks />
        </GrootUIProvider>
      </MemoryRouter>
    </AppQueryProvider>,
  );
}

const section = (name: string) => screen.findByRole("region", { name: new RegExp(`^${name}`) });

describe("Tasks page", () => {
  beforeEach(() => {
    api = fakeApi();
    useBotsStore.setState({ bots: [bot("b1", "Travel")] });
    useCodeStore.setState({ threads: null });
  });

  it("hands what you typed to a bot and lets the server pick which", async () => {
    tasksAre([]);
    api.post("/tasks/hand-over", () => ({ task: handed({}), routed: "matched" }));
    const user = userEvent.setup();
    mount();

    await user.type(
      await screen.findByLabelText("What do you want done?"),
      "Book my flight{Enter}",
    );

    await waitFor(() =>
      expect(
        api.sent<TaskHandOverBody>("POST", "/tasks/hand-over").map((request) => request.body),
      ).toEqual([{ text: "Book my flight" }]),
    );
    expect(await screen.findByText("Handed to Travel, the closest match")).toBeInTheDocument();
    expect(screen.getByLabelText("What do you want done?")).toHaveValue("");
  });

  it("keeps what you typed as your own to-do, with its date and priority read out of it", async () => {
    tasksAre([]);
    api.post("/tasks", () => task({}));
    const user = userEvent.setup();
    mount();

    await user.type(await screen.findByLabelText("What do you want done?"), "Call mom !high");
    await user.click(screen.getByRole("button", { name: "Add as my own to-do" }));

    await waitFor(() =>
      expect(api.sent<TaskCreateBody>("POST", "/tasks").map((request) => request.body)).toEqual([
        { title: "Call mom", priority: "high" },
      ]),
    );
    expect(api.sent("POST", "/tasks/hand-over")).toEqual([]);
  });

  it("groups work by what it needs, with bots' own chats that wait on you", async () => {
    tasksAre([
      task({}),
      handed({
        id: "t2",
        title: "Renew passport",
        state: "needs_you",
        waits: { approvals: 1, questions: 0 },
      }),
      handed({ id: "t3", title: "Book a table", state: "review", result: "Booked for 8pm" }),
      handed({ id: "t4", title: "Old errand", state: "done", status: "done" }),
    ]);
    useBotsStore.setState({ bots: [bot("b1", "Travel"), bot("b2", "Inbox", { questions: 1 })] });
    mount();

    const needsYou = await section("Needs you");
    expect(within(needsYou).getByText("Renew passport")).toBeInTheDocument();
    expect(within(needsYou).getByText("1 approval waiting for you")).toBeInTheDocument();
    expect(within(needsYou).getByRole("link", { name: /Inbox/ })).toHaveAttribute(
      "href",
      "/chats/b2",
    );
    expect(
      within(await section("Ready for review")).getByText("Booked for 8pm"),
    ).toBeInTheDocument();
    expect(within(await section("To do")).getByText("Water the plants")).toBeInTheDocument();
    expect(screen.queryByText("Old errand")).not.toBeInTheDocument();
  });

  it("answers a bot's approval from the task without opening its chat", async () => {
    tasksAre([handed({ state: "needs_you", waits: { approvals: 1, questions: 0 } })]);
    threadIs({
      messages: [
        { id: "m1", role: "user", text: "Book my flight", createdAt: 1, failed: false },
        { id: "m2", role: "assistant", text: "I found a fare.", createdAt: 2, failed: false },
      ],
      waits: [{ kind: "approval", taskId: 4, tool: "pay_invoice", preview: '{"amount":120}' }],
      busy: true,
    });
    api.post("/tasks/:id/approvals/:taskId", () => ({ decided: "approved" }));
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: /^Book my flight/ }));
    const card = await screen.findByRole("group", { name: "Travel asks to use pay_invoice" });
    expect(screen.getByText("I found a fare.")).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Approve" }));

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/approvals/4").map((request) => request.body)).toEqual([
        { decision: "approved" },
      ]),
    );
  });

  it("links the code a task started", async () => {
    tasksAre([
      handed({ code: [{ threadId: "t3code:42", title: "Rework billing", running: true }] }),
    ]);
    threadIs({ messages: [], waits: [], busy: false });
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: /^Book my flight/ }));

    const code = await screen.findByRole("list", { name: "Code for this task" });
    expect(within(code).getByRole("link", { name: /Rework billing.*Running/ })).toHaveAttribute(
      "href",
      "/code/t/t3code%3A42",
    );
  });

  it("sends a reply on the task's own thread", async () => {
    tasksAre([handed({ state: "review", result: "Booked the 9am" })]);
    threadIs({ messages: [], waits: [], busy: false });
    api.post("/tasks/:id/reply", () => handed({}));
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: /^Book my flight/ }));
    await user.type(await screen.findByLabelText("Reply on this task"), "Make it the 11am{Enter}");

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/reply").map((request) => request.body)).toEqual([
        { text: "Make it the 11am" },
      ]),
    );
  });

  it("marks a to-do done from its row", async () => {
    tasksAre([task({})]);
    api.patch("/tasks/:id", () => task({ status: "done", state: "done" }));
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: 'Complete "Water the plants"' }));

    await waitFor(() =>
      expect(api.sent("PATCH", "/tasks/t1").map((request) => request.body)).toEqual([
        { status: "done" },
      ]),
    );
  });

  it("opens a to-do in the editor, not in a bot thread", async () => {
    tasksAre([task({})]);
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "Water the plants" }));

    expect(await screen.findByRole("heading", { name: "Edit task" })).toBeInTheDocument();
    expect(api.requests.filter((request) => request.path.endsWith("/thread"))).toEqual([]);
  });

  it("lists finished work on the Done tab", async () => {
    tasksAre([
      handed({ id: "t4", title: "Old errand", state: "done", status: "done", result: "Sent it" }),
    ]);
    const user = userEvent.setup();
    mount();

    expect(await screen.findByText("All clear")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Done/ }));

    expect(screen.getByText("Old errand")).toBeInTheDocument();
    expect(screen.getByText("Sent it")).toBeInTheDocument();
  });
});
