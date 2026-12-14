import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui";
import { TaskPage } from "@/pages/tasks/TaskPage";
import { useBotsStore } from "@/store/bots";
import { useCodeStore } from "@/store/code";
import type { Bot, BotListEntry } from "../../../apps/web/src/shared/api/bots";
import type { CatalogModel } from "../../../apps/web/src/shared/api/models";
import type { Task, TaskThread, TaskThreadMessage } from "../../../apps/web/src/shared/api/tasks";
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

const MODEL = {
  id: "m",
  name: "Model",
  providerId: "faux",
  providerName: "Faux",
  providerKind: "faux",
  upstreamId: "m",
  type: "chat",
  engine: "pi",
  maxOutputTokens: 16_384,
  enabled: true,
  available: true,
  reasoning: false,
  contextWindow: 128_000,
  vision: false,
} as CatalogModel;

const TRAVEL = {
  ...bot("b1", "Travel"),
  systemPrompt: "",
  toolPermissions: {},
  skillIds: [],
  connectionIds: [],
  memoryEnabled: true,
  autoReview: false,
  autonomy: "prepare",
  yoloByDefault: false,
  browserProfile: "shared",
  guestIds: [],
  chatStartedAt: "2026-10-01T00:00:00.000Z",
  memoryCapturedThrough: null,
  connectionCapabilities: [],
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
} as unknown as Bot;

function said(
  role: "user" | "assistant",
  id: string,
  text: string,
  extra: Partial<TaskThreadMessage> = {},
): TaskThreadMessage {
  return { id, role, text, status: "done", createdAt: 1, failed: false, tools: [], ...extra };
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
    api.get("/bots/:id/tools", () => []);
    api.get("/skills", () => []);
    useBotsStore.setState({
      bots: [],
      fullBots: { b1: TRAVEL },
      models: [MODEL],
      canAnswer: true,
    });
    useCodeStore.setState({ threads: null });
  });

  it("answers a bot's approval on the task with the chat's own card", async () => {
    api.get("/tasks", () => [
      handed({ state: "needs_you", waits: { approvals: 1, questions: 0 } }),
    ]);
    threadIs({
      messages: [
        said("user", "m1", "Book my flight"),
        said("assistant", "m2", "I found a fare.", {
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
        }),
      ],
      waits: [{ kind: "approval", taskId: 4, tool: "pay_invoice", preview: '{"amount":120}' }],
      busy: true,
    });
    api.post("/tasks/:id/approvals/:taskId", () => ({ decided: "approved" }));
    const user = userEvent.setup();
    mount();

    const thread = await screen.findByTestId("task-thread");
    expect(within(thread).getByText("I found a fare.")).toBeInTheDocument();
    await user.click(await within(thread).findByRole("button", { name: "Approve" }));

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/approvals/4").map((request) => request.body)).toEqual([
        { decision: "approved" },
      ]),
    );
  });

  const parkedOnAQuestion = () => {
    api.get("/tasks", () => [
      handed({ state: "needs_you", waits: { approvals: 0, questions: 1 } }),
    ]);
    threadIs({
      messages: [
        said("user", "m1", "Plan a trip to Lisbon"),
        said("assistant", "m2", "Before I look at flights, a few quick choices:", {
          tools: ["ask_owner"],
          toolCalls: [
            {
              id: "q1",
              name: "ask_owner",
              args: {},
              status: "awaiting_answer",
              taskId: 7,
              questions: [
                { question: "Which dates work best?", options: [{ label: "Mar 12–15" }] },
              ],
            },
          ],
        }),
      ],
      waits: [],
      busy: true,
    });
  };

  it("says nothing is running while the bot waits on the owner's answer", async () => {
    parkedOnAQuestion();
    mount();

    await screen.findByText("Which dates work best?");
    expect(await screen.findByPlaceholderText("Reply to this task")).toBeInTheDocument();
    expect(screen.queryByText(/Travel is working/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Stop generating/ })).not.toBeInTheDocument();
  });

  it("draws the bot's lead-in above the question it asked", async () => {
    parkedOnAQuestion();
    mount();

    const question = await screen.findByText("Which dates work best?");
    const leadIn = screen.getByText("Before I look at flights, a few quick choices:");
    expect(
      leadIn.compareDocumentPosition(question) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("shows the code run a bot started as the Code hand-off card", async () => {
    api.get("/tasks", () => [handed()]);
    threadIs({
      messages: [
        said("assistant", "m1", "Started it.", {
          tools: ["code_start"],
          toolCalls: [
            {
              id: "c1",
              name: "code_start",
              args: {},
              status: "done",
              code: {
                threadId: "t3code:42",
                harness: "Native",
                title: "Remove user ID",
                cwd: null,
                url: "/code/t/t3code%3A42",
              },
            },
          ],
        }),
      ],
      waits: [],
      busy: false,
    });
    mount();

    const card = await screen.findByTestId("code-handoff");
    expect(card).toHaveTextContent("Remove user ID");
    expect(within(card).getByRole("link", { name: /Open the code run/ })).toHaveAttribute(
      "href",
      "/code/t/t3code%3A42",
    );
  });

  it("shows a reply delivered from GitHub as a reply card with its links", async () => {
    api.get("/tasks", () => [handed()]);
    threadIs({
      messages: [
        said("user", "m1", "[PR #813](https://github.com/o/r/pull/813) opened.", {
          peer: { kind: "reply", name: "GitHub" },
        }),
      ],
      waits: [],
      busy: false,
    });
    mount();

    expect(await screen.findByRole("link", { name: "PR #813" })).toHaveAttribute(
      "href",
      "https://github.com/o/r/pull/813",
    );
    expect(screen.queryByText(/\[PR #813\]/)).not.toBeInTheDocument();
  });

  it("sends a reply on the task's own thread", async () => {
    api.get("/tasks", () => [handed({ state: "review", result: "Booked the 9am" })]);
    threadIs({ messages: [], waits: [], busy: false });
    api.post("/tasks/:id/reply", () => handed());
    const user = userEvent.setup();
    mount();

    await user.type(
      await screen.findByPlaceholderText("Reply to this task"),
      "Make it the 11am{Enter}",
    );

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/reply").map((request) => request.body)).toEqual([
        { text: "Make it the 11am", whenBusy: "steer" },
      ]),
    );
  });

  it("offers files, not a mention, from the reply box's + button", async () => {
    useBotsStore.setState({ bots: [bot("b1", "Travel"), bot("b2", "Money")] });
    api.get("/tasks", () => [handed({ state: "review", result: "Booked the 9am" })]);
    threadIs({ messages: [], waits: [], busy: false });
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "Add files" }));

    expect(await screen.findByRole("menuitem", { name: /Add files or images/ })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: /Mention a bot/ })).toBeNull();
  });

  it("sends a file with the reply", async () => {
    api.get("/tasks", () => [handed({ state: "review", result: "Booked the 9am" })]);
    threadIs({ messages: [], waits: [], busy: false });
    api.post("/uploads", () => ({
      ref: {
        uploadId: "a".repeat(24),
        kind: "file",
        name: "ticket.pdf",
        mimeType: "application/pdf",
        size: 3,
      },
    }));
    api.post("/tasks/:id/reply", () => handed());
    const user = userEvent.setup();
    mount();

    const box = await screen.findByPlaceholderText("Reply to this task");
    await user.upload(
      screen.getByLabelText("Attach files"),
      new File(["pdf"], "ticket.pdf", { type: "application/pdf" }),
    );
    await waitFor(() => expect(api.sent("POST", "/uploads")).toHaveLength(1));
    await user.type(box, "Here is the ticket{Enter}");

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/reply").map((request) => request.body)).toEqual([
        { text: "Here is the ticket", attachments: ["a".repeat(24)], whenBusy: "steer" },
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
      ["Rework billing Running", "false"],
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
    expect(within(parts).getAllByRole("tab")[1]).toHaveTextContent("Rework billing Needs you");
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
    useBotsStore.setState({ bots: [{ ...bot("b1", "Travel"), projectId: "p1" }] });
    api.get("/tasks", () => [handed()]);
    threadIs({ messages: [], waits: [], busy: true });
    api.patch("/tasks/:id", () => handed({ codeEngine: "t3" }));
    const user = userEvent.setup();
    mount();

    const engine = await screen.findByRole("combobox", { name: "Where code runs" });
    expect(engine).toHaveTextContent("Default (T3 Code)");
    await user.click(engine);
    expect((await screen.findAllByRole("option")).map((option) => option.textContent)).toEqual([
      "Default (T3 Code)",
      "Here",
      "T3 Code",
    ]);
    await user.click(await screen.findByRole("option", { name: "T3 Code" }));

    await waitFor(() =>
      expect(api.sent("PATCH", "/tasks/t9").map((request) => request.body)).toEqual([
        { codeEngine: "t3" },
      ]),
    );
  });

  it("lets the owner tell the bot what to do about a task that went wrong before it ran", async () => {
    api.get("/tasks", () => [
      handed({
        title: 'Schedule "Backups" went wrong',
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
    expect(screen.getByRole("link", { name: "Started by a schedule" })).toHaveAttribute(
      "href",
      "/tasks?tab=scheduled",
    );
    const box = await screen.findByPlaceholderText("Tell Travel what to do about it");
    await user.type(box, "Clear old snapshots{Enter}");

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/reply").map((request) => request.body)).toEqual([
        { text: "Clear old snapshots", whenBusy: "steer" },
      ]),
    );
  });

  it("shows that a watch has a webhook URL without making a new one", async () => {
    api.get("/tasks", () => [handed({ origin: "watch", state: "waiting" })]);
    threadIs({ messages: [], waits: [], busy: false });
    api.get("/tasks/:id/hook", () => ({ exists: true, madeAt: "2026-10-01T00:00:00.000Z" }));
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "Webhook URL" }));

    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/has a webhook URL, made/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("textbox", { name: "Webhook URL" })).toBeNull();
    expect(within(dialog).getByRole("button", { name: "Make a new URL" })).toBeInTheDocument();
    expect(api.sent("POST", "/tasks/t9/hook")).toHaveLength(0);
  });

  it("makes a webhook URL only when asked, and shows it once to copy", async () => {
    api.get("/tasks", () => [handed({ origin: "watch", state: "waiting" })]);
    threadIs({ messages: [], waits: [], busy: false });
    api.get("/tasks/:id/hook", () => ({ exists: false, madeAt: null }));
    api.post("/tasks/:id/hook", () => ({
      url: "https://app.test/api/v1/watches/hooks/abc",
      madeAt: "2026-10-01T00:00:00.000Z",
    }));
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "Webhook URL" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      await within(dialog).findByText("This watch has no webhook URL yet."),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Make a URL" }));

    expect(await within(dialog).findByRole("textbox", { name: "Webhook URL" })).toHaveValue(
      "https://app.test/api/v1/watches/hooks/abc",
    );
    expect(api.sent("POST", "/tasks/t9/hook")).toHaveLength(1);
    expect(within(dialog).getByText(/shown only once/)).toBeInTheDocument();
    Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
    try {
      await user.click(within(dialog).getByRole("button", { name: "Copy webhook URL" }));
    } finally {
      Object.defineProperty(window, "isSecureContext", { value: false, configurable: true });
    }
    expect(await navigator.clipboard.readText()).toBe("https://app.test/api/v1/watches/hooks/abc");
  });

  it("shows a watch's own checks as quiet lines, not as messages the owner wrote", async () => {
    api.get("/tasks", () => [handed({ origin: "watch", state: "waiting" })]);
    threadIs({
      messages: [
        said("user", "m1", "New invoices in the books inbox"),
        said("assistant", "m2", "Nothing yet."),
        said("user", "m3", "", { watch: { kind: "look" } }),
        said("assistant", "m4", "NOTHING NEW"),
        said("user", "m5", "", { watch: { kind: "hook", body: '{"subject":"Acme"}' } }),
        said("assistant", "m6", "The Acme invoice arrived."),
      ],
      waits: [],
      busy: false,
    });
    mount();

    const thread = await screen.findByTestId("task-thread");
    await within(thread).findByText("The Acme invoice arrived.");
    const checks = within(thread).getAllByTestId("watch-prompt");
    expect(checks.map((check) => check.querySelector("p")?.textContent)).toEqual([
      "Watch check",
      "Watch check · a webhook arrived",
    ]);
    expect(within(checks[1]!).getByText('{"subject":"Acme"}')).toBeInTheDocument();
    expect(within(thread).getByText("New invoices in the books inbox")).toBeInTheDocument();
  });

  it("offers no webhook on a task that is not a watch", async () => {
    api.get("/tasks", () => [handed()]);
    threadIs({ messages: [], waits: [], busy: false });
    mount();

    await screen.findByRole("button", { name: "Delete task" });
    expect(screen.queryByRole("button", { name: "Webhook URL" })).toBeNull();
  });

  it("asks where code runs only on an open task whose bot has a repository or that ran code", async () => {
    const coder = { ...bot("b1", "Travel"), projectId: "p1" };
    const run = { threadId: "t3code:1", title: "Fix it", running: false, attention: null };
    const cases: [string, BotListEntry, Partial<Task>, boolean][] = [
      ["no repository, no code", bot("b1", "Travel"), {}, false],
      ["a repository", coder, {}, true],
      ["code it ran", bot("b1", "Travel"), { code: [run] }, true],
      ["finished", coder, { status: "done", state: "done" }, false],
    ];
    const seen: [string, boolean][] = [];
    for (const [name, entry, overrides] of cases) {
      useBotsStore.setState({ bots: [entry] });
      api.get("/tasks", () => [handed(overrides)]);
      threadIs({ messages: [], waits: [], busy: false });
      const view = mount();
      await screen.findByRole("button", { name: "Delete task" });
      seen.push([name, screen.queryByRole("combobox", { name: "Where code runs" }) !== null]);
      view.unmount();
    }

    expect(seen).toEqual(cases.map(([name, , , shown]) => [name, shown]));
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

  it("asks before deleting the task", async () => {
    api.get("/tasks", () => [handed()]);
    threadIs({ messages: [], waits: [], busy: false });
    api.delete("/tasks/:id", () => ({ deleted: true }));
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "Delete task" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent('Delete "Book my flight"?');
    expect(api.sent("DELETE", "/tasks/t9")).toEqual([]);
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    expect(await screen.findByText("home")).toBeInTheDocument();
    expect(api.sent("DELETE", "/tasks/t9")).toHaveLength(1);
  });

  it("offers a retry when the tasks fail to load, instead of saying the task is gone", async () => {
    let fail = true;
    api.get("/tasks", () => {
      if (fail) throw new Error("offline");
      return [handed()];
    });
    threadIs({ messages: [], waits: [], busy: false });
    const user = userEvent.setup();
    mount();

    expect(await screen.findByText("Couldn't load this task")).toBeInTheDocument();
    expect(screen.queryByText("This task is gone")).toBeNull();
    fail = false;
    await user.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByRole("heading", { name: "Book my flight" })).toBeInTheDocument();
  });

  it("says so when the task no longer exists", async () => {
    api.get("/tasks", () => []);
    mount("/tasks/missing");

    expect(await screen.findByText("This task is gone")).toBeInTheDocument();
  });
});
