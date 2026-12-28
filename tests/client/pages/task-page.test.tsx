import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes, useLocation, type InitialEntry } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui/provider";
import { TaskPage } from "../../../apps/web/src/core-plugins/tasks/web/TaskPage";
import { useBotsStore } from "@/store/bots";
import type { Bot, BotListEntry } from "../../../apps/web/src/shared/api/bots";
import type { CatalogModel } from "../../../apps/web/src/shared/api/models";
import { taskThreads } from "../../../apps/web/src/core-plugins/tasks/web/task-threads";
import {
  taskStreams,
  type Task,
  type TaskThread,
  type TaskThreadMessage,
} from "../../../apps/web/src/core-plugins/tasks/contract";
import { ApiFailure, fakeApi } from "../fakes/api";
import { handoff, pull } from "../fakes/handoff";
import { openingWith, streamAt } from "../fakes/sse";
import { AppQueryProvider } from "../query-provider";

vi.mock("@/lib/sse", async () => (await import("../fakes/sse")).sseModule);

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
    phase: "running",
    ask: null,
    unread: false,
    snoozedUntil: null,
    result: null,
    trouble: null,
    waitingFor: null,
    closeProposed: false,
    waits: { approvals: 0, questions: 0 },
    code: [],
    ...overrides,
  };
}

const ASK = {
  approve: { kind: "approve", since: "2026-10-01T00:00:00.000Z", summary: "Approve: pay_invoice" },
  answer: { kind: "answer", since: "2026-10-01T00:00:00.000Z", summary: "Travel has a question" },
  fix: { kind: "fix", since: "2026-10-01T00:00:00.000Z", summary: "It went wrong" },
} as const;

const tasksAre = (list: () => Task[]) =>
  api.get("/tasks", () => ({ tasks: list(), asks: [], needsYou: 0 }));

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
    isDefault: false,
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
  browserPlace: null,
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

const threadIs = (thread: Omit<TaskThread, "queued"> & { queued?: TaskThread["queued"] }) =>
  openingWith(
    taskStreams.thread,
    { id: "t9" },
    {
      type: "snapshot",
      state: { messages: thread.messages, busy: thread.busy, queued: thread.queued ?? [] },
    },
  );

function Home() {
  return <p>home{useLocation().search}</p>;
}

function mount(path = "/tasks/t9", before: InitialEntry[] = []) {
  return render(
    <AppQueryProvider>
      <MemoryRouter initialEntries={[...before, path]} initialIndex={before.length}>
        <GrootUIProvider>
          <Routes>
            <Route path="/tasks" element={<Home />} />
            <Route path="/tasks/:id" element={<TaskPage />} />
          </Routes>
        </GrootUIProvider>
      </MemoryRouter>
    </AppQueryProvider>,
  );
}

describe("a task's page", () => {
  beforeEach(() => {
    fireEvent.pointerDown(document.body);
    api = fakeApi();
    taskThreads.drop("t9");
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
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("answers a bot's approval on the task with the chat's own card", async () => {
    tasksAre(() => [handed({ ask: ASK.approve, waits: { approvals: 1, questions: 0 } })]);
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

  it("leaves the reply box alone while an approval waits, so a approves it on arrival", async () => {
    tasksAre(() => [handed({ ask: ASK.approve, waits: { approvals: 1, questions: 0 } })]);
    threadIs({
      messages: [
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
    expect(await screen.findByRole("button", { name: "Approve" })).toHaveAttribute(
      "title",
      "Approve (a)",
    );
    const reply = await screen.findByPlaceholderText("Reply to this task");

    await user.keyboard("a");

    await waitFor(() =>
      expect(api.sent("POST", "/tasks/t9/approvals/4").map((request) => request.body)).toEqual([
        { decision: "approved" },
      ]),
    );
    expect(reply).toHaveValue("");
    expect(reply).not.toHaveFocus();
  });

  const parkedOnAQuestion = () => {
    tasksAre(() => [handed({ ask: ASK.answer, waits: { approvals: 0, questions: 1 } })]);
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

  it("shows the work a bot handed to T3 Code as the hand-off card, with its live state", async () => {
    tasksAre(() => [handed()]);
    api.get("/t3code/handoffs/:id", () =>
      handoff("h42", {
        title: "Remove user ID",
        status: "running",
        threads: [{ threadId: "th1", link: "[Remove user ID](https://t3.test/threads/th1)" }],
        pullRequests: [pull("https://github.com/acme/site/pull/12", { state: "open" })],
        inTask: true,
      }),
    );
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
              code: { id: "h42", title: "Remove user ID", repo: "acme/site" },
            },
          ],
        }),
      ],
      waits: [],
      busy: false,
    });
    mount();

    const card = await screen.findByTestId("code-handoff");
    expect(await within(card).findByText("Working")).toBeInTheDocument();
    expect(within(card).getByText("Ran in T3 Code")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "Remove user ID" })).toHaveAttribute(
      "href",
      "https://t3.test/threads/th1",
    );
    expect(
      within(card).getByRole("link", { name: "github.com/acme/site/pull/12" }),
    ).toHaveAttribute("href", "https://github.com/acme/site/pull/12");
    expect(card.querySelector('a[href^="/code"]')).toBeNull();
  });

  it("shows a reply delivered from GitHub as a reply card with its links", async () => {
    tasksAre(() => [handed()]);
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
    tasksAre(() => [handed({ phase: "reported", result: "Booked the 9am" })]);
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
        { requestId: expect.any(String), text: "Make it the 11am", whenBusy: "steer" },
      ]),
    );
  });

  it("marks a new update seen once the owner opens it, and only then", async () => {
    let unread = true;
    tasksAre(() => [handed({ phase: "reported", result: "Booked the 9am", unread })]);
    threadIs({ messages: [said("assistant", "e2", "Booked the 9am")], waits: [], busy: false });
    api.post("/tasks/:id/seen", () => {
      unread = false;
      return handed({ phase: "reported", result: "Booked the 9am" });
    });
    mount();

    await waitFor(() => expect(api.sent("POST", "/tasks/t9/seen")).toHaveLength(1));
    expect(await screen.findByRole("heading", { name: "Book my flight" })).toBeInTheDocument();
    await waitFor(() => expect(api.sent("GET", "/tasks").length).toBeGreaterThan(1));
    expect(api.sent("POST", "/tasks/t9/seen")).toHaveLength(1);
  });

  it("shows the owner's reply at once, then the bot's answer as it is written", async () => {
    tasksAre(() => [handed({ phase: "reported", result: "Booked the 9am" })]);
    threadIs({ messages: [said("assistant", "e2", "Booked the 9am")], waits: [], busy: false });
    let accept = (_task: Task) => {};
    api.post("/tasks/:id/reply", () => new Promise<Task>((resolve) => (accept = resolve)));
    const user = userEvent.setup();
    mount();
    await user.type(
      await screen.findByPlaceholderText("Reply to this task"),
      "Make it the 11am{Enter}",
    );

    const thread = screen.getByTestId("task-thread");
    expect(await within(thread).findByText("Make it the 11am")).toBeInTheDocument();
    const [sent] = api.sent("POST", "/tasks/t9/reply");
    const { requestId } = sent!.body as { requestId: string };

    const live = streamAt(taskStreams.thread, { id: "t9" });
    live.send(
      { type: "upsert", message: { ...said("user", "e3", "Make it the 11am"), requestId } },
      { type: "busy", busy: true },
      { type: "upsert", message: { ...said("assistant", "e4", ""), status: "streaming" } },
      { type: "delta", id: "e4", text: "Moved you to " },
    );
    expect(await within(thread).findByText("Moved you to")).toBeInTheDocument();
    expect(within(thread).getAllByText("Make it the 11am")).toHaveLength(1);
    live.send({ type: "delta", id: "e4", text: "the 11am." });
    expect(await within(thread).findByText("Moved you to the 11am.")).toBeInTheDocument();
    await act(async () => accept(handed()));
  });

  it("says why a reply was refused, takes it back out of the thread and keeps it in the box", async () => {
    tasksAre(() => [handed({ phase: "reported", result: "Booked the 9am" })]);
    threadIs({ messages: [], waits: [], busy: false });
    api.post("/tasks/:id/reply", () => {
      throw new ApiFailure(409, "The bot is gone");
    });
    const user = userEvent.setup();
    mount();
    const box = await screen.findByPlaceholderText("Reply to this task");

    await user.type(box, "Window seat please{Enter}");

    expect(await screen.findByText("The bot is gone")).toBeInTheDocument();
    await waitFor(() => expect(box).toHaveValue("Window seat please"));
    expect(within(screen.getByTestId("task-thread")).queryByText("Window seat please")).toBeNull();
    await user.clear(box);
  });

  it("shows a reply held while the bot works, and cancels or edits it", async () => {
    tasksAre(() => [handed({ phase: "running" })]);
    threadIs({
      messages: [said("user", "m1", "Book my flight")],
      waits: [],
      busy: true,
      queued: [
        { requestId: "task:t9:q1", mode: "followUp", text: "Window seat please" },
        { requestId: "task:t9:q2", mode: "steer", text: "Under 400 euros" },
      ],
    });
    api.delete("/tasks/:id/messages/:requestId", () => ({ withdrawn: true }));
    const user = userEvent.setup();
    mount();

    const rows = await screen.findAllByTestId("queued-bubble");
    expect(rows.map((row) => row.textContent)).toEqual([
      "QueuedWindow seat please",
      "SteeringUnder 400 euros",
    ]);
    expect(screen.getByRole("button", { name: "Stop generating" })).toBeInTheDocument();

    await user.click(within(rows[1]!).getByRole("button", { name: "Cancel this message" }));
    await waitFor(() =>
      expect(api.sent("DELETE", "/tasks/t9/messages/task%3At9%3Aq2")).toHaveLength(1),
    );

    await user.click(within(rows[0]!).getByRole("button", { name: "Edit queued message" }));
    await waitFor(() =>
      expect(screen.getByPlaceholderText("Reply to this task")).toHaveValue("Window seat please"),
    );
    expect(api.sent("DELETE", "/tasks/t9/messages/task%3At9%3Aq1")).toHaveLength(1);
  });

  it("offers files, not a mention, from the reply box's + button", async () => {
    useBotsStore.setState({ bots: [bot("b1", "Travel"), bot("b2", "Money")] });
    tasksAre(() => [handed({ phase: "reported", result: "Booked the 9am" })]);
    threadIs({ messages: [], waits: [], busy: false });
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "Add files" }));

    expect(await screen.findByRole("menuitem", { name: /Add files or images/ })).toBeVisible();
    expect(screen.queryByRole("menuitem", { name: /Mention a bot/ })).toBeNull();
  });

  it("sends a file with the reply", async () => {
    tasksAre(() => [handed({ phase: "reported", result: "Booked the 9am" })]);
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
        {
          requestId: expect.any(String),
          text: "Here is the ticket",
          attachments: ["a".repeat(24)],
          whenBusy: "steer",
        },
      ]),
    );
  });

  it("lists what the task handed to T3 Code, with no tabs", async () => {
    tasksAre(() => [
      handed({
        origin: "suggestion",
        code: [
          handoff("h1", {
            title: "Rework billing",
            status: "running",
            inTask: true,
            pullRequests: [pull("https://github.com/acme/site/pull/12", { state: "draft" })],
          }),
          handoff("h2", {
            title: "Fix the footer",
            status: "unsent",
            summary: "T3 Code is not set up.",
            inTask: true,
          }),
        ],
      }),
    ]);
    threadIs({ messages: [], waits: [], busy: false });
    mount();

    expect(await screen.findByText("Suggested by Travel")).toBeInTheDocument();
    const handoffs = screen.getByRole("region", { name: "Coding work" });
    const [working, unsent] = Array.from(
      handoffs.querySelectorAll<HTMLElement>(":scope > ul > li"),
    );
    expect(working).toHaveTextContent("Rework billing");
    expect(within(working!).getByText("Working")).toBeInTheDocument();
    expect(within(working!).getByText("Draft")).toBeInTheDocument();
    expect(within(working!).getByRole("button", { name: "Stop Rework billing" })).toBeEnabled();
    expect(within(working!).queryByRole("textbox")).toBeNull();
    expect(within(unsent!).getByText("Not sent")).toBeInTheDocument();
    expect(within(unsent!).getByText("T3 Code is not set up.")).toBeInTheDocument();
    expect(within(unsent!).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Where code runs" })).toBeNull();
  });

  it("shows what a hand-off asks and sends the owner's reply to T3 Code", async () => {
    const asking = handoff("h1", {
      title: "Rework billing",
      status: "needs_user",
      question: "Approve running the migration?",
      inTask: true,
    });
    tasksAre(() => [handed({ ask: ASK.answer, code: [asking] })]);
    api.post("/t3code/handoffs/:id/reply", () => ({ ...asking, status: "running" }));
    threadIs({ messages: [], waits: [], busy: false });
    const user = userEvent.setup();
    mount();

    const handoffs = await screen.findByRole("region", { name: "Coding work" });
    expect(within(handoffs).getByText("Approve running the migration?")).toBeInTheDocument();
    await user.type(within(handoffs).getByRole("textbox", { name: "Your reply" }), "Go ahead");
    tasksAre(() => [handed({ code: [{ ...asking, status: "running", question: null }] })]);
    await user.click(within(handoffs).getByRole("button", { name: "Reply" }));

    await waitFor(() =>
      expect(api.sent("POST", "/t3code/handoffs/h1/reply").map((request) => request.body)).toEqual([
        { text: "Go ahead" },
      ]),
    );
    await waitFor(() => expect(screen.queryByText("Approve running the migration?")).toBeNull());
    expect(within(handoffs).getByText("Working")).toBeInTheDocument();
  });

  it("moves the task to another bot", async () => {
    tasksAre(() => [handed({ phase: "reported", result: "Booked the 9am" })]);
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

  it("lets the owner tell the bot what to do about a task that went wrong before it ran", async () => {
    tasksAre(() => [
      handed({
        title: 'Schedule "Backups" went wrong',
        conversationId: null,
        origin: "schedule",
        phase: "failed",
        ask: ASK.fix,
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
        { requestId: expect.any(String), text: "Clear old snapshots", whenBusy: "steer" },
      ]),
    );
  });

  it("links the settings page a failed task's trouble names", async () => {
    tasksAre(() => [
      handed({
        conversationId: null,
        phase: "failed",
        ask: ASK.fix,
        trouble:
          'It could not start: Model "m" can\'t run right now (disabled). Check Settings → Models.',
      }),
    ]);
    threadIs({ messages: [], waits: [], busy: false });
    mount();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("(disabled). Check Settings → Models.");
    expect(within(alert).getByRole("link", { name: "Settings → Models" })).toHaveAttribute(
      "href",
      "/settings/models",
    );
  });

  it("shows that a watch has a webhook URL without making a new one", async () => {
    tasksAre(() => [handed({ origin: "watch", phase: "waiting" })]);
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
    tasksAre(() => [handed({ origin: "watch", phase: "waiting" })]);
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
    tasksAre(() => [handed({ origin: "watch", phase: "waiting" })]);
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
    tasksAre(() => [handed()]);
    threadIs({ messages: [], waits: [], busy: false });
    mount();

    await screen.findByRole("button", { name: "More task actions" });
    expect(screen.queryByRole("button", { name: "Webhook URL" })).toBeNull();
  });

  it("marks the task done and goes back to Home", async () => {
    tasksAre(() => [handed({ phase: "reported", result: "Booked" })]);
    threadIs({ messages: [], waits: [], busy: false });
    api.patch("/tasks/:id", () => handed({ status: "done", phase: "done" }));
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "Mark done" }));

    expect(await screen.findByText("home")).toBeInTheDocument();
    expect(api.sent("PATCH", "/tasks/t9").map((request) => request.body)).toEqual([
      { status: "done" },
    ]);
  });

  it("marks the task done with Escape then x from the reply box, and Undo on the toast reopens it", async () => {
    tasksAre(() => [handed({ phase: "reported", result: "Booked" })]);
    threadIs({ messages: [], waits: [], busy: false });
    api.patch("/tasks/:id", () => handed({ status: "done", phase: "done" }));
    const user = userEvent.setup();
    mount();
    expect(await screen.findByRole("button", { name: "Mark done" })).toHaveAttribute(
      "title",
      "Mark done (x)",
    );
    const reply = await screen.findByPlaceholderText("Reply to this task");
    await waitFor(() => expect(reply).toHaveFocus());

    await user.keyboard("{Escape}x");

    expect(reply).toHaveValue("");

    expect(await screen.findByText("home")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(api.sent("PATCH", "/tasks/t9").map((request) => request.body)).toEqual([
        { status: "done" },
        { status: "in_progress" },
      ]),
    );
  });

  it("deletes at once from the menu, and sends the delete only once Undo is gone", async () => {
    let tasks = [handed()];
    tasksAre(() => tasks);
    threadIs({ messages: [], waits: [], busy: false });
    api.delete("/tasks/:id", () => {
      tasks = [];
      return { deleted: true };
    });
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    mount();

    expect(screen.queryByRole("button", { name: "Delete task" })).toBeNull();
    await user.click(await screen.findByRole("button", { name: "More task actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete task" }));

    expect(await screen.findByText(/^home/)).toBeInTheDocument();
    expect(await screen.findByText("Deleted")).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(api.sent("DELETE", "/tasks/t9")).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(6_000));
    expect(api.sent("DELETE", "/tasks/t9")).toHaveLength(1);
  });

  it("keeps the task when Undo is pressed on the Deleted toast", async () => {
    tasksAre(() => [handed()]);
    threadIs({ messages: [], waits: [], busy: false });
    api.delete("/tasks/:id", () => ({ deleted: true }));
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout"] });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    mount();

    await user.click(await screen.findByRole("button", { name: "More task actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete task" }));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await act(() => vi.advanceTimersByTimeAsync(10_000));

    expect(api.sent("DELETE", "/tasks/t9")).toEqual([]);
  });

  it("sends a held delete at once when the page is closed", async () => {
    tasksAre(() => [handed()]);
    threadIs({ messages: [], waits: [], busy: false });
    api.delete("/tasks/:id", () => ({ deleted: true }));
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "More task actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete task" }));
    expect(api.sent("DELETE", "/tasks/t9")).toEqual([]);
    fireEvent(window, new Event("pagehide"));

    await waitFor(() => expect(api.sent("DELETE", "/tasks/t9")).toHaveLength(1));
  });

  it("goes back to the Home entry it came from when the task is done", async () => {
    tasksAre(() => [handed({ phase: "reported", result: "Booked" })]);
    threadIs({ messages: [], waits: [], busy: false });
    api.patch("/tasks/:id", () => handed({ status: "done", phase: "done" }));
    const user = userEvent.setup();
    mount({ pathname: "/tasks/t9", state: { from: "home" } } as unknown as string, [
      "/tasks?tab=activity",
    ]);

    await user.click(await screen.findByRole("button", { name: "Mark done" }));

    expect(await screen.findByText("home?tab=activity")).toBeInTheDocument();
  });

  it("reopens a finished bot task to its bot, with Undo", async () => {
    let tasks = [handed({ status: "done", phase: "done", result: "Booked" })];
    tasksAre(() => tasks);
    threadIs({ messages: [], waits: [], busy: false });
    api.patch<{ status: Task["status"] }>("/tasks/:id", (request) => {
      tasks = [handed({ status: request.body.status, result: "Booked", phase: "reported" })];
      return tasks[0];
    });
    const user = userEvent.setup();
    mount();

    await user.click(await screen.findByRole("button", { name: "Reopen" }));

    expect(await screen.findByText("Reopened")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Mark done" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(api.sent("PATCH", "/tasks/t9").map((request) => request.body)).toEqual([
        { status: "in_progress" },
        { status: "done" },
      ]),
    );
  });

  it("offers a retry when the tasks fail to load, instead of saying the task is gone", async () => {
    let fail = true;
    tasksAre(() => {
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
    tasksAre(() => []);
    mount("/tasks/missing");

    expect(await screen.findByText("This task is gone")).toBeInTheDocument();
  });
});

describe("a to-do's page", () => {
  const todo = (overrides: Partial<Task> = {}): Task =>
    handed({
      id: "t1",
      title: "Water the plants",
      status: "todo",
      phase: "todo",
      bot: null,
      conversationId: null,
      ...overrides,
    });

  beforeEach(() => {
    api = fakeApi();
    useBotsStore.setState({ bots: [{ ...bot("b1", "Travel"), isDefault: true }] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sets the due date from typed words like fri 5pm", async () => {
    tasksAre(() => [todo()]);
    api.patch("/tasks/:id", () => todo());
    const user = userEvent.setup();
    mount("/tasks/t1");

    await user.click(await screen.findByRole("button", { name: "Add a due date" }));
    await user.type(screen.getByRole("textbox", { name: "Due" }), "fri 5pm{Enter}");

    await waitFor(() =>
      expect(api.sent("PATCH", "/tasks/t1").map((request) => request.body)).toEqual([
        { dueAt: "2026-11-13T17:00:00.000Z" },
      ]),
    );
  });

  it("sets the due date with one press of a preset, and says when typed words are no date", async () => {
    tasksAre(() => [todo({ dueAt: "2026-11-13T17:00:00.000Z" })]);
    api.patch("/tasks/:id", () => todo());
    const user = userEvent.setup();
    mount("/tasks/t1");

    await user.click(await screen.findByRole("button", { name: /^Due .*, change$/ }));
    await user.type(screen.getByRole("textbox", { name: "Due" }), "whenever{Enter}");
    expect(screen.getByRole("alert")).toHaveTextContent("That is not a date I can read.");
    await user.click(screen.getByRole("button", { name: "Tomorrow" }));
    await user.click(await screen.findByRole("button", { name: /^Due .*, change$/ }));
    await user.click(screen.getByRole("button", { name: "None" }));

    await waitFor(() =>
      expect(api.sent("PATCH", "/tasks/t1").map((request) => request.body)).toEqual([
        { dueAt: "2026-11-07T23:59:00.000Z" },
        { dueAt: null },
      ]),
    );
  });

  it("renames it, sets its priority and keeps notes", async () => {
    tasksAre(() => [todo()]);
    api.patch("/tasks/:id", () => todo());
    const user = userEvent.setup();
    mount("/tasks/t1");

    await user.click(await screen.findByRole("button", { name: "Water the plants" }));
    const title = screen.getByRole("textbox", { name: "Title" });
    await user.clear(title);
    await user.type(title, "Water the ferns{Enter}");
    await user.click(screen.getByRole("combobox", { name: "Priority" }));
    await user.click(await screen.findByRole("option", { name: "Urgent" }));
    await user.type(screen.getByRole("textbox", { name: "Notes" }), "Twice a week");
    await user.keyboard("{Meta>}{Enter}{/Meta}");

    await waitFor(() =>
      expect(api.sent("PATCH", "/tasks/t1").map((request) => request.body)).toEqual([
        { title: "Water the ferns" },
        { priority: "urgent" },
        { description: "Twice a week" },
      ]),
    );
  });

  it("hands the to-do to a bot from its page", async () => {
    tasksAre(() => [todo()]);
    api.post("/tasks/:id/move", () => todo({ bot: { id: "b1", name: "Travel" } }));
    const user = userEvent.setup();
    mount("/tasks/t1");

    await user.click(await screen.findByRole("combobox", { name: "Hand to a bot" }));
    await user.click(await screen.findByRole("option", { name: /^Travel/ }));

    expect(await screen.findByText("Handed to Travel")).toBeInTheDocument();
    expect(api.sent("POST", "/tasks/t1/move").map((request) => request.body)).toEqual([
      { botId: "b1" },
    ]);
  });
});
