import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes, useLocation, useParams } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui";
import { Tasks } from "../../../apps/web/src/core-plugins/tasks/web/Tasks";
import { useBotsStore } from "@/store/bots";
import { useUiStore } from "@/store/ui";
import { useSnoozeStore } from "../../../apps/web/src/core-plugins/tasks/web/snoozes";
import type { BotListEntry } from "../../../apps/web/src/shared/api/bots";
import type { Routine } from "../../../apps/web/src/core-plugins/routines/contract";
import type {
  Task,
  TaskCreateBody,
  TaskHandOverBody,
} from "../../../apps/web/src/core-plugins/tasks/contract";
import type { T3CodeStatus } from "../../../apps/web/src/core-plugins/t3code/contract";
import { ApiFailure, fakeApi } from "../fakes/api";
import { handoff } from "../fakes/handoff";
import { AppQueryProvider } from "../query-provider";
import { botStream } from "../fakes/sse";

vi.mock("@/lib/sse", async () => (await import("../fakes/sse")).sseModule);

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
    closeProposed: false,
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
    isDefault: false,
    ...overrides,
  };
}

const tasksAre = (tasks: Task[]) => api.get("/tasks", () => tasks);

function Search() {
  return <output data-testid="search">{useLocation().search}</output>;
}

function TaskPageStub() {
  return <p>task page {useParams().id}</p>;
}

function mount(at = "/tasks") {
  return render(
    <AppQueryProvider>
      <MemoryRouter initialEntries={[at]}>
        <GrootUIProvider>
          <Routes>
            <Route path="/tasks" element={<Tasks />} />
            <Route path="/tasks/:id" element={<TaskPageStub />} />
          </Routes>
          <Search />
        </GrootUIProvider>
      </MemoryRouter>
    </AppQueryProvider>,
  );
}

const section = (name: string) => screen.findByRole("region", { name: new RegExp(`^${name}`) });

describe("Tasks page", () => {
  beforeEach(() => {
    fireEvent.pointerDown(document.body);
    useUiStore.setState({ homeCursor: null, foldedSections: [] });
    useSnoozeStore.setState({ snoozes: {} });
    api = fakeApi();
    useBotsStore.setState({
      bots: [bot("b1", "Travel")],
      botsLoaded: true,
      modelsLoaded: false,
      canAnswer: false,
    });
  });

  it("hands what you typed to a bot and lets the server pick which", async () => {
    tasksAre([]);
    api.post("/tasks/hand-over", () => ({
      task: handed({}),
      routed: "matched",
      alternative: null,
    }));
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

  it("keeps what you typed as your own to-do with Ctrl+Enter, handing nothing over", async () => {
    tasksAre([]);
    api.post("/tasks", () => task({}));
    const user = userEvent.setup();
    mount();

    await user.type(
      await screen.findByLabelText("What do you want done?"),
      "Call mom{Control>}{Enter}{/Control}",
    );

    await waitFor(() =>
      expect(api.sent<TaskCreateBody>("POST", "/tasks").map((request) => request.body)).toEqual([
        { title: "Call mom" },
      ]),
    );
    expect(api.sent("POST", "/tasks/hand-over")).toEqual([]);
  });

  it("starts the picker on the default bot, listed first and marked", async () => {
    useBotsStore.setState({ bots: [bot("b1", "Travel"), bot("b2", "Chief", { isDefault: true })] });
    tasksAre([]);
    api.post("/tasks/hand-over", () => ({
      task: handed({ bot: { id: "b2", name: "Chief" } }),
      routed: "chosen",
      alternative: null,
    }));
    const user = userEvent.setup();
    mount();

    expect(await screen.findByRole("combobox", { name: "Who takes it" })).toHaveTextContent(
      "Chief",
    );
    await user.type(screen.getByLabelText("What do you want done?"), "Plan my week{Enter}");

    await waitFor(() =>
      expect(
        api.sent<TaskHandOverBody>("POST", "/tasks/hand-over").map((request) => request.body),
      ).toEqual([{ text: "Plan my week", botId: "b2" }]),
    );
    expect(await screen.findByText("Handed to Chief")).toBeInTheDocument();
    await user.click(screen.getByRole("combobox", { name: "Who takes it" }));
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual([
      "Auto, pick a bot for me",
      "Chief",
      "Travel",
    ]);
    expect(within(options[1]!).getByLabelText("Default bot")).toBeInTheDocument();
  });

  it("names the default bot when Auto finds no bot whose area fits", async () => {
    tasksAre([]);
    api.post("/tasks/hand-over", () => ({
      task: handed({}),
      routed: "default",
      alternative: null,
    }));
    const user = userEvent.setup();
    mount();

    await user.type(
      await screen.findByLabelText("What do you want done?"),
      "Find a plumber{Enter}",
    );

    expect(await screen.findByText("Handed to Travel, your default bot")).toBeInTheDocument();
  });

  it("asks for a first bot instead of handing over while there are none", async () => {
    useBotsStore.setState({ bots: [], botsLoaded: true });
    useUiStore.setState({ botDialogOpen: false });
    tasksAre([]);
    const user = userEvent.setup();
    mount();

    await user.type(await screen.findByLabelText("What do you want done?"), "Plan a trip{Enter}");

    expect(screen.getByText(/You have no bots yet/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hand over" })).toBeDisabled();
    expect(api.sent("POST", "/tasks/hand-over")).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Create your first bot" }));
    expect(useUiStore.getState().botDialogOpen).toBe(true);
  });

  it("points to Settings → Models on Home when no model can run", async () => {
    useBotsStore.setState({ modelsLoaded: true, canAnswer: false });
    tasksAre([]);
    mount();

    expect(await screen.findByRole("link", { name: "Add a model" })).toHaveAttribute(
      "href",
      "/settings/models",
    );
    useBotsStore.setState({ canAnswer: true });
    await waitFor(() => expect(screen.queryByRole("link", { name: "Add a model" })).toBeNull());
  });

  it("sends a first-time owner to add a model before a bot, since a bot can't be made without one", async () => {
    useBotsStore.setState({ bots: [], botsLoaded: true, modelsLoaded: true, canAnswer: false });
    tasksAre([]);
    mount();

    expect(await screen.findByRole("link", { name: "Add a model" })).toHaveAttribute(
      "href",
      "/settings/models",
    );
    expect(screen.queryByRole("button", { name: "Create your first bot" })).toBeNull();
  });

  it("hands to the bot named with a leading @, picked from the list, then goes back to the default bot", async () => {
    useBotsStore.setState({ bots: [bot("b1", "Travel"), bot("b2", "Chief", { isDefault: true })] });
    tasksAre([]);
    api.post("/tasks/hand-over", () => ({
      task: handed({}),
      routed: "chosen",
      alternative: null,
    }));
    const user = userEvent.setup();
    mount();
    const box = await screen.findByLabelText("What do you want done?");

    await user.type(box, "@Tr");
    expect(await screen.findByRole("option", { name: /Travel/ })).toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(box).toHaveValue("@Travel ");
    expect(screen.getByRole("combobox", { name: "Who takes it" })).toHaveTextContent("Travel");
    await user.keyboard("Book my flight{Enter}");

    await waitFor(() =>
      expect(
        api.sent<TaskHandOverBody>("POST", "/tasks/hand-over").map((request) => request.body),
      ).toEqual([{ text: "Book my flight", botId: "b1" }]),
    );
    await waitFor(() => expect(box).toHaveValue(""));
    expect(screen.getByRole("combobox", { name: "Who takes it" })).toHaveTextContent("Chief");
  });

  it("picks a bot in the hand-over box with the arrow keys and Enter", async () => {
    useBotsStore.setState({
      bots: [bot("b1", "Travel"), bot("b2", "Chief", { isDefault: true }), bot("b3", "Money")],
    });
    tasksAre([]);
    const user = userEvent.setup();
    mount();
    const box = await screen.findByLabelText("What do you want done?");

    await user.type(box, "@");
    const options = await screen.findAllByRole("option");
    expect(options.map((option) => option.textContent)).toEqual(["Travel", "Chief", "Money"]);
    expect(options[0]).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowDown}");
    expect((await screen.findAllByRole("option"))[1]).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect((await screen.findAllByRole("option"))[2]).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");

    expect(box).toHaveValue("@Chief ");
    expect(box).toHaveProperty("selectionStart", 7);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByRole("combobox", { name: "Who takes it" })).toHaveTextContent("Chief");
    expect(api.sent("POST", "/tasks/hand-over")).toEqual([]);
  });

  it("offers bots only for an @ that leads the hand-over box, and Escape closes the list", async () => {
    useBotsStore.setState({ bots: [bot("b1", "Travel"), bot("b2", "Chief", { isDefault: true })] });
    tasksAre([]);
    const user = userEvent.setup();
    mount();
    const box = await screen.findByLabelText("What do you want done?");

    await user.type(box, "Ask @");
    expect(screen.queryByRole("listbox")).toBeNull();
    await user.clear(box);
    await user.type(box, "@");
    expect(await screen.findByRole("listbox")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(box).toHaveValue("@");
  });

  it("replaces the bot picked in the hand-over box when a second one is picked before it", async () => {
    useBotsStore.setState({ bots: [bot("b1", "Travel"), bot("b2", "Chief", { isDefault: true })] });
    tasksAre([]);
    api.post("/tasks/hand-over", () => ({
      task: handed({}),
      routed: "chosen",
      alternative: null,
    }));
    const user = userEvent.setup();
    mount();
    const box = await screen.findByLabelText<HTMLTextAreaElement>("What do you want done?");

    await user.type(box, "@Tr{Enter}");
    expect(box).toHaveValue("@Travel ");
    expect(screen.getByRole("combobox", { name: "Who takes it" })).toHaveTextContent("Travel");
    await user.type(box, "@Ch", { initialSelectionStart: 0, initialSelectionEnd: 0 });
    await user.keyboard("{Enter}");

    expect(box).toHaveValue("@Chief @Travel ");
    expect(screen.getByRole("combobox", { name: "Who takes it" })).toHaveTextContent("Chief");
    await user.type(box, "pack{Enter}");
    await waitFor(() =>
      expect(
        api.sent<TaskHandOverBody>("POST", "/tasks/hand-over").map((request) => request.body),
      ).toEqual([{ text: "@Travel pack", botId: "b2" }]),
    );
  });

  it("leaves the keys alone in the hand-over box while an input method composes", async () => {
    useBotsStore.setState({ bots: [bot("b1", "Travel"), bot("b2", "Chief", { isDefault: true })] });
    tasksAre([]);
    const user = userEvent.setup();
    mount();
    const box = await screen.findByLabelText("What do you want done?");

    await user.type(box, "@");
    await screen.findByRole("listbox");
    fireEvent.keyDown(box, { key: "Enter", isComposing: true });

    expect(box).toHaveValue("@");
    expect(await screen.findByRole("listbox")).toBeInTheDocument();
    expect(api.sent("POST", "/tasks/hand-over")).toEqual([]);
  });

  it("goes back to the default bot after handing to the one picked in the menu", async () => {
    useBotsStore.setState({ bots: [bot("b1", "Travel"), bot("b2", "Chief", { isDefault: true })] });
    tasksAre([]);
    api.post("/tasks/hand-over", () => ({
      task: handed({}),
      routed: "chosen",
      alternative: null,
    }));
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("combobox", { name: "Who takes it" }));
    await user.click(await screen.findByRole("option", { name: "Travel" }));
    await waitFor(() => expect(screen.getByLabelText("What do you want done?")).toHaveFocus());
    await user.keyboard("Book my flight{Enter}");

    await waitFor(() =>
      expect(
        api.sent<TaskHandOverBody>("POST", "/tasks/hand-over").map((request) => request.body),
      ).toEqual([{ text: "Book my flight", botId: "b1" }]),
    );
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Who takes it" })).toHaveTextContent("Chief"),
    );
  });

  it("opens on the first row that needs you, so a approves it at once and the highlight moves to the next", async () => {
    const asks = (id: string, title: string, taskId: number, updatedAt: string) =>
      handed({
        id,
        title,
        updatedAt,
        state: "needs_you",
        waits: { approvals: 1, questions: 0 },
      });
    let tasks = [
      asks("t2", "Pay the invoice", 5, "2026-10-02T00:00:00.000Z"),
      asks("t1", "Book my flight", 4, "2026-10-01T00:00:00.000Z"),
    ];
    api.get("/tasks", () => tasks);
    api.get<never>("/tasks/:id/thread", (request) => {
      const taskId = request.params.id === "t1" ? 4 : 5;
      const waiting = tasks.some(
        (row) => row.id === request.params.id && row.state === "needs_you",
      );
      return {
        messages: [
          {
            id: `m${taskId}`,
            role: "assistant",
            text: "",
            status: "streaming",
            createdAt: 1,
            failed: false,
            tools: ["pay_invoice"],
            toolCalls: [
              {
                id: `c${taskId}`,
                name: "pay_invoice",
                args: { amount: taskId },
                status: waiting ? "awaiting_approval" : "done",
                taskId,
              },
            ],
          },
        ],
        waits: [],
        busy: true,
      };
    });
    api.post("/tasks/:id/approvals/:taskId", (request) => {
      tasks = tasks.map((row) =>
        row.id === request.params.id
          ? { ...row, state: "working", waits: { approvals: 0, questions: 0 } }
          : row,
      );
      return { decided: "approved" };
    });
    const user = userEvent.setup();
    mount();
    const rowOf = (title: string) => screen.getByText(title).closest("li")!;

    await waitFor(() =>
      expect(rowOf("Book my flight")).toHaveAttribute("data-highlighted", "true"),
    );
    expect(screen.getByLabelText("What do you want done?")).not.toHaveFocus();
    const approve = await within(rowOf("Book my flight")).findByRole("button", { name: "Approve" });
    await waitFor(() => expect(approve).toHaveAttribute("title", "Approve (a)"));

    await user.keyboard("a");

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t1/approvals/4").map((request) => request.body)).toEqual([
        { decision: "approved" },
      ]),
    );
    await waitFor(() =>
      expect(rowOf("Pay the invoice")).toHaveAttribute("data-highlighted", "true"),
    );
    await waitFor(() =>
      expect(
        within(rowOf("Pay the invoice")).getByRole("button", { name: "Approve" }),
      ).toHaveAttribute("title", "Approve (a)"),
    );
    await user.keyboard("a");

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t2/approvals/5").map((request) => request.body)).toEqual([
        { decision: "approved" },
      ]),
    );
    expect(api.sent("POST", "/tasks/t1/approvals/4")).toHaveLength(1);
  });

  it("c and / put the cursor in the hand-over box, and ↓ from the empty box goes back to the list", async () => {
    tasksAre([handed({ state: "needs_you", trouble: "The site was down" })]);
    api.get("/tasks/:id/thread", () => ({ messages: [], waits: [], busy: false }));
    const user = userEvent.setup();
    mount();
    const box = screen.getByLabelText("What do you want done?");
    const row = () => screen.getByText("Book my flight").closest("li")!;
    await waitFor(() => expect(row()).toHaveAttribute("data-highlighted", "true"));
    expect(box).not.toHaveFocus();

    await user.keyboard("c");
    expect(box).toHaveFocus();
    expect(box).toHaveValue("");

    await user.keyboard("{ArrowDown}");
    expect(box).not.toHaveFocus();
    expect(row()).toHaveFocus();

    await user.keyboard("/");
    expect(box).toHaveFocus();
    expect(box).toHaveValue("");
  });

  it("is ready to type on Home without a click", async () => {
    tasksAre([]);
    mount();

    await waitFor(() => expect(screen.getByLabelText("What do you want done?")).toHaveFocus());
  });

  it("keeps what you typed as your own to-do, with its date and priority read out of it", async () => {
    tasksAre([]);
    api.post("/tasks", () => task({}));
    const user = userEvent.setup();
    mount();

    await user.type(await screen.findByLabelText("What do you want done?"), "Call mom !high");
    await user.click(screen.getByRole("button", { name: "Just a to-do" }));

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

    const needsYou = await section("Blocked on you");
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
    expect(screen.getByRole("button", { name: 'Complete "Water the plants"' })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: 'Complete "Renew passport"' })).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Home" })).toBeInTheDocument();
    expect(screen.queryByText("Old errand")).not.toBeInTheDocument();
  });

  it("answers a bot's approval on Home, without opening the task", async () => {
    tasksAre([handed({ state: "needs_you", waits: { approvals: 1, questions: 0 } })]);
    api.get("/tasks/:id/thread", () => ({
      messages: [
        {
          id: "m1",
          role: "assistant",
          text: "",
          status: "streaming",
          createdAt: 1,
          failed: false,
          tools: ["pay_invoice"],
          toolCalls: [
            {
              id: "c1",
              name: "pay_invoice",
              args: { amount: 120 },
              status: "awaiting_approval",
              taskId: 4,
            },
          ],
        },
      ],
      waits: [{ kind: "approval", taskId: 4, tool: "pay_invoice", preview: '{"amount":120}' }],
      busy: true,
    }));
    api.post("/tasks/:id/approvals/:taskId", () => ({ decided: "approved" }));
    api.get("/tasks/:id/approvals/:taskId/intent", () => ({
      intent: "Pay the March invoice of $120",
    }));
    const user = userEvent.setup();
    mount();

    expect(
      await screen.findByText("Travel wants to pay the March invoice of $120"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Approve" }));

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/approvals/4").map((request) => request.body)).toEqual([
        { decision: "approved" },
      ]),
    );
    await waitFor(() => expect(screen.queryByRole("button", { name: "Approve" })).toBeNull());
    expect(screen.queryByText("task page t9")).toBeNull();
  });

  it("answers an approval from a bot's own chat on Home, without opening the chat", async () => {
    tasksAre([]);
    useBotsStore.setState({ bots: [bot("b2", "Inbox", { approvals: 1 })] });
    api.post("/bots/:id/approvals/:taskId", () => ({ decided: "approved" }));
    const user = userEvent.setup();
    mount();

    const needsYou = await section("Blocked on you");
    botStream("b2").send({
      type: "snapshot",
      state: {
        messages: [
          {
            id: "m1",
            role: "assistant",
            text: "",
            status: "streaming",
            createdAt: 1,
            toolCalls: [
              {
                id: "c1",
                name: "pay_invoice",
                args: { amount: 120 },
                status: "awaiting_approval",
                taskId: 6,
              },
            ],
          },
        ],
        busy: true,
        queued: [],
      },
    });
    await user.click(await within(needsYou).findByRole("button", { name: "Approve" }));

    await waitFor(() =>
      expect(api.sent("POST", "/bots/b2/approvals/6").map((request) => request.body)).toEqual([
        { decision: "approved" },
      ]),
    );
    expect(within(needsYou).getByRole("link", { name: /Inbox/ })).toHaveAttribute(
      "href",
      "/chats/b2",
    );
  });

  it("denies a tool approval inline on Home and removes it once resolved", async () => {
    tasksAre([handed({ state: "needs_you", waits: { approvals: 1, questions: 0 } })]);
    api.get("/tasks/:id/thread", () => ({
      messages: [
        {
          id: "m1",
          role: "assistant",
          text: "",
          status: "streaming",
          createdAt: 1,
          failed: false,
          tools: ["delete_file"],
          toolCalls: [
            {
              id: "c1",
              name: "delete_file",
              args: { path: "notes.txt" },
              status: "awaiting_approval",
              taskId: 8,
            },
          ],
        },
      ],
      waits: [
        { kind: "approval", taskId: 8, tool: "delete_file", preview: '{"path":"notes.txt"}' },
      ],
      busy: true,
    }));
    api.post("/tasks/:id/approvals/:taskId", () => ({ decided: "denied" }));
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "Deny" }));

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/approvals/8").map((request) => request.body)).toEqual([
        { decision: "denied" },
      ]),
    );
    await waitFor(() => expect(screen.queryByRole("button", { name: "Deny" })).toBeNull());
    expect(screen.queryByText("task page t9")).toBeNull();
  });

  it("supports Always allow and vault approvals inline on Home", async () => {
    tasksAre([handed({ state: "needs_you", waits: { approvals: 2, questions: 0 } })]);
    api.get("/tasks/:id/thread", () => ({
      messages: [
        {
          id: "m1",
          role: "assistant",
          text: "",
          status: "streaming",
          createdAt: 1,
          failed: false,
          tools: ["pay_invoice", "http_request"],
          toolCalls: [
            {
              id: "c1",
              name: "pay_invoice",
              args: { amount: 120 },
              status: "awaiting_approval",
              taskId: 4,
            },
            {
              id: "c2",
              name: "http_request",
              args: {},
              status: "awaiting_approval",
              taskId: 6,
              vault: {
                handle: "stripe-key",
                label: "Stripe API key",
                tool: "http_request",
                target: "https://api.stripe.com",
                grantable: true,
              },
            },
          ],
        },
      ],
      waits: [],
      busy: true,
    }));
    api.post("/tasks/:id/approvals/:taskId", () => ({ decided: "approved" }));
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "Always allow" }));
    await user.click(await screen.findByRole("button", { name: "For this chat" }));

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/approvals/4").map((request) => request.body)).toEqual([
        { decision: "approved", alwaysAllow: "pay_invoice" },
      ]),
    );
    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/approvals/6").map((request) => request.body)).toEqual([
        { decision: "approved", grant: true },
      ]),
    );
  });

  it("a approves the highlighted row's vault approval on Home", async () => {
    tasksAre([handed({ state: "needs_you", waits: { approvals: 1, questions: 0 } })]);
    api.get("/tasks/:id/thread", () => ({
      messages: [
        {
          id: "m1",
          role: "assistant",
          text: "",
          status: "streaming",
          createdAt: 1,
          failed: false,
          tools: ["http_request"],
          toolCalls: [
            {
              id: "c2",
              name: "http_request",
              args: {},
              status: "awaiting_approval",
              taskId: 6,
              vault: {
                handle: "stripe-key",
                label: "Stripe API key",
                tool: "http_request",
                target: "https://api.stripe.com",
                grantable: false,
              },
            },
          ],
        },
      ],
      waits: [],
      busy: true,
    }));
    api.post("/tasks/:id/approvals/:taskId", () => ({ decided: "approved" }));
    const user = userEvent.setup();
    mount();
    const approve = await screen.findByRole("button", { name: /Approve once/ });
    await waitFor(() => expect(approve).toHaveAttribute("title", "Approve once (a)"));

    await user.keyboard("a");

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/approvals/6").map((request) => request.body)).toEqual([
        { decision: "approved" },
      ]),
    );
  });

  it("answers a bot's question on Home with the chat's stepped card, by number key", async () => {
    tasksAre([handed({ state: "needs_you", waits: { approvals: 0, questions: 1 } })]);
    api.get("/tasks/:id/thread", () => ({
      messages: [
        {
          id: "m1",
          role: "assistant",
          text: "",
          status: "streaming",
          createdAt: 1,
          failed: false,
          tools: ["ask_owner"],
          toolCalls: [
            {
              id: "c1",
              name: "ask_owner",
              args: {},
              status: "awaiting_answer",
              taskId: 5,
              questions: [
                {
                  question: "Window or aisle?",
                  options: [{ label: "Window" }, { label: "Aisle" }],
                },
              ],
            },
          ],
        },
      ],
      waits: [{ kind: "question", taskId: 5 }],
      busy: true,
    }));
    api.post("/tasks/:id/questions/:taskId", () => ({ answered: true }));
    const user = userEvent.setup();
    mount();

    const card = await screen.findByRole("group", { name: "Questions from Travel" });
    expect(within(card).getByText("Travel has a question for you")).toBeInTheDocument();
    expect(
      within(card).getByText("Or open the task and reply to skip these questions."),
    ).toBeInTheDocument();

    await user.keyboard("2");

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/questions/5").map((request) => request.body)).toEqual([
        { answers: [{ selected: ["Aisle"] }] },
      ]),
    );
  });

  it("replies inline to a task's T3 Code hand-off on Home and keeps an Open link", async () => {
    const asking = handoff("h1", {
      title: "Rework billing",
      status: "needs_user",
      question: "Approve running the migration?",
      inTask: true,
    });
    tasksAre([handed({ state: "needs_you", code: [asking] })]);
    api.get("/tasks/:id/thread", () => ({ messages: [], waits: [], busy: false }));
    api.post("/t3code/handoffs/:id/reply", () => ({ ...asking, status: "running" }));
    const user = userEvent.setup();
    mount();

    const needs = await section("Blocked on you");
    expect(within(needs).getByText("Approve running the migration?")).toBeInTheDocument();

    await user.type(within(needs).getByRole("textbox", { name: "Your reply" }), "Go ahead");
    await user.click(within(needs).getByRole("button", { name: "Reply" }));

    await waitFor(() =>
      expect(api.sent("POST", "/t3code/handoffs/h1/reply").map((request) => request.body)).toEqual([
        { text: "Go ahead" },
      ]),
    );

    await user.click(within(needs).getByRole("link", { name: 'Open "Book my flight"' }));
    expect(await screen.findByText("task page t9")).toBeInTheDocument();
  });

  it("lists a task that went wrong as one row when no card waits under it", async () => {
    tasksAre([handed({ state: "needs_you", trouble: "The check URL could not be fetched" })]);
    api.get("/tasks/:id/thread", () => ({ messages: [], waits: [], busy: false }));
    mount();

    const needs = await section("Blocked on you");
    await waitFor(() => expect(api.sent("GET", "/tasks/t9/thread")).toHaveLength(1));
    expect(within(needs).getAllByRole("listitem")).toHaveLength(1);
  });

  it("counts every schedule the Scheduled tab lists, paused ones included", async () => {
    tasksAre([]);
    const routine = (id: string, name: string, overrides: Partial<Routine> = {}) =>
      ({
        id,
        botId: "b1",
        botName: "Travel",
        name,
        schedule: { kind: "cron", expr: "0 9 * * 1-5" },
        scheduleDescription: "Every weekday at 9:00",
        enabled: true,
        done: false,
        nextRunAt: null,
        ...overrides,
      }) as Routine;
    api.get("/routines", () => [
      routine("r1", "Check fares to Lisbon"),
      routine("r2", "Paused digest", { enabled: false }),
      routine("r3", "Finished countdown", { done: true }),
    ]);
    api.get("/routines/runs/recent", () => ({ runs: [] }));
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("tab", { name: /^Scheduled\s*3$/ }));

    const list = await screen.findByRole("list", { name: "Scheduled work" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(within(list).getByRole("switch", { name: "Pause Check fares to Lisbon" })).toBeChecked();
    expect(within(list).getByRole("switch", { name: "Resume Paused digest" })).not.toBeChecked();
  });

  it("opens on the Scheduled tab when the link asks for it", async () => {
    tasksAre([]);
    api.get("/routines", () => []);
    api.get("/routines/runs/recent", () => ({ runs: [] }));
    mount("/tasks?tab=scheduled");

    expect(await screen.findByText("Nothing is scheduled")).toBeInTheDocument();
  });

  it("keeps the open tab and the picked bot in the address, so a reload stays there", async () => {
    tasksAre([handed({ id: "t2", state: "done", status: "done", completedAt: "2026-10-02" })]);
    useBotsStore.setState({ bots: [bot("b1", "Travel"), bot("b2", "Books")] });
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("tab", { name: /^Done/ }));
    expect(screen.getByTestId("search")).toHaveTextContent("?tab=done");
    await user.click(screen.getByRole("combobox", { name: "Show one bot" }));
    await user.click(await screen.findByRole("option", { name: "Books" }));
    expect(screen.getByTestId("search")).toHaveTextContent("?tab=done&bot=b2");
    await user.click(screen.getByRole("tab", { name: /^Needs you/ }));
    expect(screen.getByTestId("search")).toHaveTextContent("?bot=b2");
  });

  it("opens a handed task on its own page from a real link", async () => {
    tasksAre([handed({ state: "review", result: "Booked the 9am" })]);
    const user = userEvent.setup();
    mount();

    const row = await screen.findByRole("link", { name: /^Book my flight/ });
    expect(row).toHaveAttribute("href", "/tasks/t9");
    await user.click(row);

    expect(await screen.findByText("task page t9")).toBeInTheDocument();
  });

  it("shows one bot's work when that bot is picked", async () => {
    tasksAre([
      handed({ id: "t2", title: "Renew passport" }),
      handed({ id: "t3", title: "File expenses", bot: { id: "b2", name: "Books" } }),
    ]);
    useBotsStore.setState({ bots: [bot("b1", "Travel"), bot("b2", "Books")] });
    const user = userEvent.setup();
    mount("/tasks?tab=progress");

    const filter = await screen.findByRole("combobox", { name: "Show one bot" });
    expect(filter).toHaveTextContent("All bots");
    await user.click(filter);
    await user.click(await screen.findByRole("option", { name: "Books" }));

    expect(filter).toHaveTextContent("Books");

    expect(screen.getByText("File expenses")).toBeInTheDocument();
    expect(screen.queryByText("Renew passport")).not.toBeInTheDocument();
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

  it("keeps the highlighted row when the owner leaves Home and comes back", async () => {
    api.get("/tasks", () => [
      task({ id: "t1", title: "Water the plants" }),
      task({ id: "t2", title: "File expenses", updatedAt: "2026-09-01T00:00:00.000Z" }),
    ]);
    const user = userEvent.setup();
    const first = mount();
    await screen.findByText("File expenses");
    await user.keyboard("{Escape}jj");
    expect(screen.getByText("File expenses").closest("li")).toHaveAttribute(
      "data-highlighted",
      "true",
    );
    first.unmount();

    mount();
    await screen.findByText("File expenses");
    expect(screen.getByText("File expenses").closest("li")).toHaveAttribute(
      "data-highlighted",
      "true",
    );
    expect(screen.getByText("Water the plants").closest("li")).not.toHaveAttribute(
      "data-highlighted",
    );
  });

  it("walks the inbox with j and k, and x marks the highlighted task done before the server answers", async () => {
    let tasks = [
      task({ id: "t1", title: "Water the plants" }),
      task({ id: "t2", title: "File expenses", updatedAt: "2026-09-01T00:00:00.000Z" }),
    ];
    api.get("/tasks", () => tasks);
    let answer!: () => void;
    api.patch<{ status: string }>("/tasks/:id", (request) =>
      new Promise<void>((resolve) => (answer = resolve)).then(() => {
        tasks = tasks.map((row) =>
          row.id === request.params.id
            ? { ...row, status: request.body.status as Task["status"], state: "done" }
            : row,
        );
        return tasks.find((row) => row.id === request.params.id);
      }),
    );
    const user = userEvent.setup();
    mount();
    await screen.findByText("File expenses");
    const rowOf = (title: string) => screen.getByText(title).closest("li")!;
    await user.keyboard("j");
    expect(screen.getByLabelText("What do you want done?")).toHaveValue("j");
    await user.clear(screen.getByLabelText("What do you want done?"));

    await user.keyboard("{Escape}j");
    expect(rowOf("Water the plants")).toHaveAttribute("data-highlighted", "true");
    await user.keyboard("j");
    expect(rowOf("File expenses")).toHaveAttribute("data-highlighted", "true");
    expect(rowOf("Water the plants")).not.toHaveAttribute("data-highlighted");
    await user.keyboard("x");

    await waitFor(() => expect(screen.queryByText("File expenses")).not.toBeInTheDocument());
    expect(await screen.findByText("Marked done")).toBeInTheDocument();
    expect(api.sent("PATCH", "/tasks/t2").map((request) => request.body)).toEqual([
      { status: "done" },
    ]);
    answer();
  });

  it("Undo on the Marked done toast puts the task back", async () => {
    let tasks = [task({ id: "t1", title: "Water the plants" })];
    api.get("/tasks", () => tasks);
    api.patch<{ status: Task["status"] }>("/tasks/:id", (request) => {
      const status = request.body.status;
      tasks = tasks.map((row) => ({ ...row, status, state: status === "done" ? "done" : "todo" }));
      return tasks[0];
    });
    const user = userEvent.setup();
    mount();
    await screen.findByText("Water the plants");

    await user.keyboard("{Escape}jx");
    await user.click(await screen.findByRole("button", { name: "Undo" }));

    expect(await screen.findByText("Water the plants")).toBeInTheDocument();
    await waitFor(() =>
      expect(api.sent("PATCH", "/tasks/t1").map((request) => request.body)).toEqual([
        { status: "done" },
        { status: "todo" },
      ]),
    );
  });

  it("takes the task off the list at once, and puts it back when the server refuses", async () => {
    tasksAre([task({})]);
    let refuse!: () => void;
    api.patch("/tasks/:id", () =>
      new Promise<void>((resolve) => (refuse = resolve)).then(() => {
        throw new ApiFailure(500, "Database is busy");
      }),
    );
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: 'Complete "Water the plants"' }));

    expect(screen.queryByText("Water the plants")).not.toBeInTheDocument();
    refuse();
    expect(await screen.findByText("Database is busy")).toBeInTheDocument();
    expect(await screen.findByText("Water the plants")).toBeInTheDocument();
  });

  it("opens the highlighted row with Enter", async () => {
    tasksAre([handed({})]);
    const user = userEvent.setup();
    mount("/tasks?tab=progress");
    await screen.findByText("Book my flight");

    await user.keyboard("{Escape}{Enter}");
    expect(screen.queryByText("task page t9")).not.toBeInTheDocument();
    await user.keyboard("j{Enter}");

    expect(await screen.findByText("task page t9")).toBeInTheDocument();
  });

  it("keeps running work off the first tab and says how much is in progress", async () => {
    tasksAre([handed({}), handed({ id: "t8", title: "File expenses", state: "waiting" })]);
    const user = userEvent.setup();
    mount();

    expect(await screen.findByText("Nothing needs you")).toBeInTheDocument();
    expect(
      screen.getByText("2 in progress. You will see it here when a bot needs you."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Book my flight")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /^In progress/ }));
    expect(screen.getByTestId("search")).toHaveTextContent("?tab=progress");
    expect(within(await section("Working")).getByText("Book my flight")).toBeInTheDocument();
    expect(within(await section("Waiting")).getByText("File expenses")).toBeInTheDocument();
  });

  it("snoozes an item off Needs you until later, and Bring back returns it", async () => {
    tasksAre([handed({ state: "review", result: "Booked the 9am" })]);
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: 'Snooze "Book my flight"' }));
    await user.click(await screen.findByRole("menuitem", { name: /^Tomorrow/ }));

    expect(await screen.findByText("Nothing needs you")).toBeInTheDocument();
    expect(await screen.findByText(/^Snoozed until /)).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /^In progress/ }));
    const snoozed = await section("Snoozed");
    expect(within(snoozed).getByText("Book my flight")).toBeInTheDocument();

    await user.click(within(snoozed).getByRole("button", { name: 'Bring back "Book my flight"' }));
    await user.click(screen.getByRole("tab", { name: /^Needs you/ }));
    expect(
      within(await section("Ready for review")).getByText("Book my flight"),
    ).toBeInTheDocument();
  });

  it("h opens the snooze choices for the highlighted row", async () => {
    tasksAre([handed({ state: "review", result: "Booked the 9am" })]);
    const user = userEvent.setup();
    mount();
    await screen.findByText("Book my flight");

    await user.keyboard("{Escape}jh");

    expect(await screen.findByRole("menuitem", { name: /^In an hour/ })).toBeInTheDocument();
  });

  it("closes every result that is ready for review with Mark all done", async () => {
    let tasks = [
      handed({ id: "t2", title: "Book a table", state: "review", result: "Booked for 8pm" }),
      handed({ id: "t3", title: "Renew passport", state: "review", result: "Form sent" }),
    ];
    api.get("/tasks", () => tasks);
    api.patch<{ status: string }>("/tasks/:id", (request) => {
      tasks = tasks.map((row) =>
        row.id === request.params.id ? { ...row, status: "done", state: "done" } : row,
      );
      return tasks.find((row) => row.id === request.params.id);
    });
    const user = userEvent.setup();
    mount();

    const review = await section("Ready for review");
    await user.click(within(review).getByRole("button", { name: "Mark all done" }));

    await waitFor(() => expect(screen.queryByText("Book a table")).not.toBeInTheDocument());
    expect(screen.queryByText("Renew passport")).not.toBeInTheDocument();
    expect(await screen.findByText("Marked 2 done")).toBeInTheDocument();
    expect(api.sent("PATCH", "/tasks/t2").map((request) => request.body)).toEqual([
      { status: "done" },
    ]);
    expect(api.sent("PATCH", "/tasks/t3").map((request) => request.body)).toEqual([
      { status: "done" },
    ]);
  });

  it("Enter does the highlighted row's next step: it closes a result the bot says is finished", async () => {
    tasksAre([handed({ state: "review", result: "Booked the 9am", closeProposed: true })]);
    api.patch<{ status: string }>("/tasks/:id", () => handed({ state: "done", status: "done" }));
    const user = userEvent.setup();
    mount();
    await screen.findByText("Book my flight");

    await user.keyboard("{Escape}j");
    expect(screen.getByText("Mark done ↵")).toBeInTheDocument();
    await user.keyboard("{Enter}");

    expect(await screen.findByText("Marked done")).toBeInTheDocument();
    expect(screen.queryByText("task page t9")).not.toBeInTheDocument();
    expect(api.sent("PATCH", "/tasks/t9").map((request) => request.body)).toEqual([
      { status: "done" },
    ]);
  });

  it("Enter starts a highlighted suggestion, and o opens it instead", async () => {
    const suggestion = handed({ id: "t5", state: "suggested", conversationId: null });
    tasksAre([suggestion]);
    api.post("/tasks/t5/start", () => ({ ...suggestion, state: "working" }));
    const user = userEvent.setup();
    mount();
    await screen.findByText("Book my flight");

    await user.keyboard("{Escape}j{Enter}");
    await waitFor(() => expect(api.sent("POST", "/tasks/t5/start")).toHaveLength(1));

    await user.keyboard("o");
    expect(await screen.findByText("task page t5")).toBeInTheDocument();
  });

  it("folds a group to one line that names what is in it", async () => {
    tasksAre([task({}), task({ id: "t2", title: "File expenses" })]);
    const user = userEvent.setup();
    mount();

    const todo = await section("To do");
    await user.click(within(todo).getByRole("button", { name: /^To do/ }));

    expect(within(todo).queryByRole("link", { name: "Water the plants" })).toBeNull();
    expect(within(todo).getByText("Water the plants · File expenses")).toBeInTheDocument();
    await user.click(within(todo).getByRole("button", { name: /^To do/ }));
    expect(within(todo).getByRole("link", { name: "Water the plants" })).toBeInTheDocument();
  });

  it("opens a to-do on its page like any task, with no dialog", async () => {
    tasksAre([task({})]);
    const user = userEvent.setup();
    mount();

    const row = await screen.findByRole("link", { name: "Water the plants" });
    expect(row).toHaveAttribute("href", "/tasks/t1");
    await user.click(row);

    expect(await screen.findByText("task page t1")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lists finished work on the Done tab", async () => {
    tasksAre([
      handed({ id: "t4", title: "Old errand", state: "done", status: "done", result: "Sent it" }),
    ]);
    const user = userEvent.setup();
    mount();

    expect(await screen.findByText("Nothing needs you")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Done/ }));

    expect(screen.getByText("Old errand")).toBeInTheDocument();
    expect(screen.getByText("Sent it")).toBeInTheDocument();
  });

  it("starts a suggestion or dismisses it from its row", async () => {
    const suggestion = handed({
      id: "t5",
      title: "Renew the domain",
      description: "It expires on Friday",
      status: "todo",
      conversationId: null,
      origin: "suggestion",
      state: "suggested",
    });
    tasksAre([suggestion, { ...suggestion, id: "t6", title: "Chase the invoice" }]);
    api.post("/tasks/t5/start", () => ({ ...suggestion, state: "working" }));
    api.post("/tasks/t6/dismiss", () => ({ ok: true }));
    const user = userEvent.setup();
    mount();

    const suggested = await section("Suggested");
    expect(within(suggested).getAllByText("It expires on Friday")).toHaveLength(2);
    await user.click(within(suggested).getByRole("button", { name: 'Start "Renew the domain"' }));
    await user.click(
      within(suggested).getByRole("button", { name: 'Dismiss "Chase the invoice"' }),
    );

    await waitFor(() => expect(api.sent("POST", "/tasks/t6/dismiss")).toHaveLength(1));
    expect(api.sent("POST", "/tasks/t5/start")).toHaveLength(1);
  });

  it("dismisses a suggestion with a reason the bot keeps", async () => {
    tasksAre([
      handed({
        id: "t6",
        title: "Chase the invoice",
        status: "todo",
        conversationId: null,
        origin: "suggestion",
        state: "suggested",
      }),
    ]);
    api.post("/tasks/t6/dismiss", () => ({ deleted: true }));
    const user = userEvent.setup();
    mount();

    await user.click(
      await screen.findByRole("button", { name: 'Dismiss "Chase the invoice" with a reason' }),
    );
    expect((await screen.findAllByRole("menuitem")).map((item) => item.textContent)).toEqual([
      "Not relevant",
      "Already done",
      "Not now",
    ]);
    await user.click(await screen.findByRole("menuitem", { name: "Already done" }));

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t6/dismiss").map((request) => request.body)).toEqual([
        { reason: "Already done" },
      ]),
    );
  });

  it("marks a task ready for review done in one tap, whether or not its bot proposed it", async () => {
    tasksAre([
      handed({ state: "review", result: "Renewed until 2028", closeProposed: true }),
      handed({ id: "t2", title: "Compare laptops", state: "review", result: "The 14 inch one" }),
    ]);
    api.patch("/tasks/:id", () => handed({ status: "done", state: "done" }));
    const user = userEvent.setup();
    mount();

    const review = await section("Ready for review");
    await user.click(within(review).getByRole("button", { name: 'Mark "Book my flight" done' }));
    await user.click(within(review).getByRole("button", { name: 'Mark "Compare laptops" done' }));

    await waitFor(() => {
      expect(api.sent("PATCH", "/tasks/t9").map((request) => request.body)).toEqual([
        { status: "done" },
      ]);
      expect(api.sent("PATCH", "/tasks/t2").map((request) => request.body)).toEqual([
        { status: "done" },
      ]);
    });
  });

  it("offers to move a routed task to the other bot that fit", async () => {
    tasksAre([]);
    api.post("/tasks/hand-over", () => ({
      task: handed({}),
      routed: "matched",
      alternative: { id: "b2", name: "Books" },
    }));
    api.post("/tasks/:id/move", () => handed({ bot: { id: "b2", name: "Books" } }));
    const user = userEvent.setup();
    mount();

    await user.type(
      await screen.findByLabelText("What do you want done?"),
      "Book my flight{Enter}",
    );
    await user.click(await screen.findByRole("button", { name: "Move to Books" }));

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/move").map((request) => request.body)).toEqual([
        { botId: "b2" },
      ]),
    );
    expect(await screen.findByText("Moved to Books")).toBeInTheDocument();
  });

  it("lists a hand-off that asks under Needs you and sends your reply to T3 Code", async () => {
    tasksAre([]);
    const asking = handoff("h1", {
      title: "Rework billing",
      status: "needs_user",
      question: "Run the migration on staging first?",
    });
    api.get("/t3code/handoffs", () => [
      asking,
      handoff("h2", { title: "Inside a task", status: "needs_user", inTask: true }),
      handoff("h3", { title: "Still going", status: "running" }),
    ]);
    api.post("/t3code/handoffs/:id/reply", () => ({ ...asking, status: "running" }));
    const user = userEvent.setup();
    mount();

    const needs = await section("Blocked on you");
    expect(within(needs).getAllByRole("listitem")).toHaveLength(1);
    expect(within(needs).getByText("Rework billing")).toBeInTheDocument();
    expect(within(needs).getByText("Travel · acme/site")).toBeInTheDocument();
    expect(within(needs).getByText("Run the migration on staging first?")).toBeInTheDocument();
    expect(within(needs).getByRole("button", { name: "Reply" })).toBeDisabled();

    await user.type(within(needs).getByRole("textbox", { name: "Your reply" }), "Yes, staging");
    api.get("/t3code/handoffs", () => [{ ...asking, status: "running" }]);
    await user.click(within(needs).getByRole("button", { name: "Reply" }));

    await waitFor(() =>
      expect(api.sent("POST", "/t3code/handoffs/h1/reply").map((request) => request.body)).toEqual([
        { text: "Yes, staging" },
      ]),
    );
    await waitFor(() => expect(screen.queryByText("Rework billing")).toBeNull());
  });

  it("stops a hand-off that asks from its row", async () => {
    tasksAre([]);
    const asking = handoff("h1", { title: "Rework billing", status: "needs_user" });
    api.get("/t3code/handoffs", () => [asking]);
    api.post("/t3code/handoffs/:id/stop", () => ({ ...asking, status: "stopped" }));
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "Stop Rework billing" }));

    await waitFor(() => expect(api.sent("POST", "/t3code/handoffs/h1/stop")).toHaveLength(1));
  });

  it("dismisses a hand-off that asks, and keeps it off Needs you while it stays dismissed", async () => {
    tasksAre([]);
    const asking = handoff("h1", {
      title: "Fix Select scroll",
      status: "needs_user",
      question: "Which Select?",
    });
    api.get("/t3code/handoffs", () => [asking]);
    api.post("/t3code/handoffs/:id/dismiss", () => ({ ...asking, dismissed: true }));
    const user = userEvent.setup();
    mount();

    const needs = await section("Blocked on you");
    api.get("/t3code/handoffs", () => [{ ...asking, dismissed: true }]);
    await user.click(within(needs).getByRole("button", { name: "Dismiss Fix Select scroll" }));

    await waitFor(() => expect(api.sent("POST", "/t3code/handoffs/h1/dismiss")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText("Fix Select scroll")).toBeNull());
    expect(screen.queryByRole("region", { name: /^Needs you/ })).toBeNull();
  });

  it("asks you to sign in to T3 Code again when its sign-in ran out", async () => {
    tasksAre([]);
    api.get("/t3code", (): T3CodeStatus => ({
      ready: false,
      problem: "sign_in",
      detail: "The T3 Code sign-in ran out.",
      signedIn: false,
      tokenExpiresAt: null,
      renews: false,
      checkedAt: "2026-10-01T00:00:00.000Z",
      baseUrl: "https://t3.test",
    }));
    mount();

    const needs = await section("Blocked on you");
    expect(within(needs).getByRole("link", { name: /Sign in to T3 Code again/ })).toHaveAttribute(
      "href",
      "/settings/mcp",
    );
  });

  it("hands what you typed to a bot as a watch when Watch is on", async () => {
    tasksAre([]);
    api.post("/tasks/hand-over", () => ({
      task: handed({ origin: "watch", title: "New invoices in the inbox" }),
      routed: "matched",
      alternative: null,
    }));
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "Watch" }));
    expect(screen.queryByRole("button", { name: "Just a to-do" })).toBeNull();
    await user.type(
      screen.getByRole("textbox", { name: "What do you want done?" }),
      "New invoices in the inbox",
    );
    await user.click(screen.getByRole("button", { name: "Start watching" }));

    await waitFor(() =>
      expect(
        api.sent("POST", "/tasks/hand-over").map((request) => request.body as TaskHandOverBody),
      ).toEqual([{ text: "New invoices in the inbox", watch: true }]),
    );
    expect(await screen.findByRole("button", { name: "Watch" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });
});
