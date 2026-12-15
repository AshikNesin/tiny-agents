/**
 * @vitest-environment jsdom
 *
 * Assistant turn rendering (ChatMessageView). Regression for the empty reply
 * card: a tool-only turn (trace rows, no text) must not paint the reply-card
 * surface once settled.
 */
import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import { ChatMessageView } from "@/components/ChatMessageView";
import { chatTimeline, type TimelineMessage } from "@/lib/chat-timeline";
import type { ChatMessage } from "@/lib/chat-types";
import { OwnerActionsProvider } from "@/lib/owner-actions";
import { ToolImageContext } from "@/lib/tool-images";
import { AppQueryProvider } from "../query-provider";

vi.mock("streamdown", () => ({
  Streamdown: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

function msg(overrides: Partial<ChatMessage>): ChatMessage {
  return {
    id: "m1",
    role: "assistant",
    text: "",
    status: "done",
    createdAt: 0,
    ...overrides,
  };
}

const base = {
  botName: "Chief",
  botId: "b1",
};

describe("ChatMessageView reply card", () => {
  it("does not render a reply card for a settled tool-only turn", () => {
    render(
      <ChatMessageView
        message={msg({
          toolCalls: [
            {
              id: "t1",
              name: "list_routines",
              args: {},
              status: "done",
              output: "[]",
              durationMs: 2,
            },
          ],
        })}
        {...base}
      />,
    );
    expect(document.querySelector('[data-slot="reply-card"]')).not.toBeInTheDocument();
    expect(screen.getByText("list routines")).toBeInTheDocument();
  });

  it("renders the reply card for a settled turn with text", () => {
    render(<ChatMessageView message={msg({ text: "Done — deleted." })} {...base} />);
    expect(document.querySelector('[data-slot="reply-card"]')).toBeInTheDocument();
    expect(screen.getByText(/Done/)).toBeInTheDocument();
  });

  it("shows the thinking pulse for a streaming turn with no text yet", () => {
    render(<ChatMessageView message={msg({ status: "streaming" })} {...base} />);
    expect(screen.getByRole("status", { name: "thinking…" })).toBeInTheDocument();
    expect(document.querySelector('[data-slot="reply-card"]')).not.toBeInTheDocument();
  });

  it("lets a running tool row stand in for the thinking pulse", () => {
    render(
      <ChatMessageView
        message={msg({
          status: "streaming",
          toolCalls: [{ id: "t1", name: "list_routines", args: {}, status: "running" }],
        })}
        {...base}
      />,
    );
    expect(screen.queryByRole("status", { name: "thinking…" })).not.toBeInTheDocument();
    expect(document.querySelector('[data-slot="reply-card"]')).not.toBeInTheDocument();
  });

  it("renders bot replies as plain text with no per-message avatar", () => {
    render(<ChatMessageView message={msg({ text: "hi there" })} {...base} />);
    const card = document.querySelector('[data-slot="reply-card"]');
    expect(card).toHaveAttribute("data-variant", "plain");
    expect(card).not.toHaveClass("bg-bubble");
    expect(document.querySelector("img")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy message" })).toBeInTheDocument();
  });

  it("renders the owner's message as a tinted bubble", () => {
    render(<ChatMessageView message={msg({ role: "user", text: "my question" })} {...base} />);
    const pill = screen.getByText("my question").parentElement;
    expect(pill).toHaveClass("bg-bubble-user");
    expect(document.querySelector('[data-slot="reply-card"]')).not.toBeInTheDocument();
  });

  it("renders the card with the error notice for a failed empty turn", () => {
    render(<ChatMessageView message={msg({ status: "error", error: "boom" })} {...base} />);
    const card = document.querySelector('[data-slot="reply-card"]');
    expect(card).not.toBeNull();
    expect(card).toHaveTextContent("boom");
  });
});

describe("a reply's work line", () => {
  const calls = [
    {
      id: "t1",
      name: "list_routines",
      args: {},
      status: "done" as const,
      output: "[]",
      durationMs: 1200,
    },
    {
      id: "t2",
      name: "list_tasks",
      args: {},
      status: "error" as const,
      output: "boom",
      durationMs: 300,
    },
  ];

  it("folds the work into one quiet line under the lead-in it follows, and opens to a list of steps", () => {
    render(
      <ChatMessageView
        message={msg({
          text: "Two routines.",
          reasoning: "Check routines, then tasks",
          toolCalls: calls,
        })}
        {...base}
      />,
    );

    const work = screen.getByTestId("reply-work");
    expect(work).toHaveTextContent("list routines and list tasks");
    expect(work).toHaveTextContent("1 failed");
    expect(work).toHaveTextContent("1.5s");
    const text = screen.getByText("Two routines.");
    expect(text.compareDocumentPosition(work) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Thought")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /list routines and list tasks/ }));
    const steps = screen.getByTestId("work-steps");
    expect(steps).toHaveTextContent("Thought");
    expect(steps).toHaveTextContent("list routines");
    expect(steps).toHaveTextContent("list tasks");
  });

  it("stays one live line while the bot works, naming the running step", () => {
    render(
      <ChatMessageView
        message={msg({
          status: "streaming",
          createdAt: Date.now(),
          toolCalls: [
            calls[0],
            { id: "t3", name: "list_tasks", args: { status: "todo" }, status: "running" },
          ],
        })}
        {...base}
      />,
    );
    expect(screen.getByTestId("reply-work")).toHaveTextContent("list tasks todo");
    expect(screen.queryByTestId("work-steps")).not.toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "thinking…" })).not.toBeInTheDocument();
  });

  it("renders a reasoning-only turn as one flat collapsible thinking row without nesting", () => {
    render(
      <ChatMessageView
        message={
          {
            ...msg({
              text: "Ready.",
              reasoning: "First line of thought.\nSecond line of thought.",
              createdAt: 4000,
            }),
            startedAt: 1000,
          } as TimelineMessage
        }
        {...base}
      />,
    );

    const work = screen.getByTestId("reply-work");
    const trigger = screen.getByRole("button", { name: /Thought/ });
    expect(work).toHaveTextContent("Thought");
    expect(work).toHaveTextContent("First line of thought. Second line of thought.");
    expect(work).toHaveTextContent("3.0s");
    expect(screen.queryByTestId("work-steps")).not.toBeInTheDocument();

    fireEvent.click(trigger);
    const body = screen.getByTestId("work-steps");
    expect(body).toHaveTextContent("First line of thought.");
    expect(body).toHaveTextContent("Second line of thought.");
    expect(screen.getAllByRole("button", { name: /Thought/ })).toHaveLength(1);
  });

  it("renders flat key-value arguments, formatted JSON output, and exit code when a step opens", () => {
    render(
      <ChatMessageView
        message={msg({
          toolCalls: [
            {
              id: "t1",
              name: "call_tool",
              args: {
                name: "read_thread",
                arguments: { limit: 5, view: "messages", includeMeta: true },
              },
              status: "error",
              output: '{"ok":false,"reason":"missing"}',
              exitCode: 2,
              approval: "auto",
              durationMs: 420,
            },
          ],
        })}
        {...base}
      />,
    );

    const stepButton = screen.getByRole("button", { name: /read thread/ });
    expect(stepButton).toHaveTextContent("auto-approved");
    expect(stepButton).toHaveTextContent("420ms");

    fireEvent.click(stepButton);
    expect(document.querySelector('[data-slot="code-block"]')).not.toBeInTheDocument();
    expect(screen.getByText("limit")).toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument();
    expect(screen.getByText("messages")).toBeInTheDocument();
    expect(screen.getByText("true")).toBeInTheDocument();
    expect(screen.getByText('{"ok":false,"reason":"missing"}')).toBeInTheDocument();
    expect(screen.getByText("exit 2")).toBeInTheDocument();
  });
});

describe("a step's screenshot", () => {
  it("shows a small thumbnail on the work line and on the step, linked to the full image", () => {
    render(
      <ToolImageContext.Provider value={(callId) => `/api/v1/bots/b1/tool-images/${callId}`}>
        <ChatMessageView
          message={msg({
            toolCalls: [
              { id: "s1", name: "browser_screenshot", args: {}, status: "done", image: true },
              { id: "s2", name: "browser_snapshot", args: {}, status: "done" },
            ],
          })}
          {...base}
        />
      </ToolImageContext.Provider>,
    );
    expect(screen.getAllByAltText("Screenshot")).toHaveLength(1);
    fireEvent.click(
      screen.getByRole("button", { name: /browser screenshot and browser snapshot/ }),
    );
    const shots = screen.getAllByAltText("Screenshot");
    expect(shots).toHaveLength(2);
    expect(shots[1]).toHaveAttribute("src", "/api/v1/bots/b1/tool-images/s1");
    expect(screen.getByTitle("Open screenshot")).toHaveAttribute(
      "href",
      "/api/v1/bots/b1/tool-images/s1",
    );
  });
});

describe("a reply drawn in the order it happened", () => {
  it("puts steps from earlier silent rounds above the answer, and its own later steps under it", () => {
    const [item] = chatTimeline(
      [
        msg({
          id: "r1",
          toolCalls: [{ id: "s1", name: "memory_search", args: {}, status: "done" }],
        }),
        msg({
          id: "r2",
          text: "You liked Alfama last time.",
          toolCalls: [{ id: "s2", name: "list_tasks", args: {}, status: "done" }],
        }),
      ],
      [],
    );
    if (item.kind !== "message") throw new Error("expected one merged reply");
    render(<ChatMessageView message={item.message as TimelineMessage} {...base} />);

    const [above, below] = screen.getAllByTestId("reply-work");
    const text = screen.getByText("You liked Alfama last time.");
    expect(above).toHaveTextContent("memory search");
    expect(below).toHaveTextContent("list tasks");
    expect(above.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(text.compareDocumentPosition(below) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("a task's report in the bot's chat", () => {
  it("shows a link to the task and its report, not a bold heading", () => {
    render(
      <MemoryRouter>
        <ChatMessageView
          message={msg({
            posted: true,
            requestId: "task:t42:report:e9",
            text: "**Find a standing desk**\n\nThe Flexispot E7 is the pick.",
          })}
          {...base}
        />
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: /Find a standing desk/ });
    expect(link).toHaveAttribute("href", "/tasks/t42");
    expect(link).toHaveTextContent("Task");
    expect(screen.getByText("The Flexispot E7 is the pick.")).toBeInTheDocument();
    expect(
      screen.queryByText("**Find a standing desk**", { exact: false }),
    ).not.toBeInTheDocument();
  });

  it("leaves other posts, such as a routine's, as plain replies", () => {
    render(
      <ChatMessageView
        message={msg({ posted: true, requestId: "routine:r1:run:3", text: "Digest ready." })}
        {...base}
      />,
    );
    expect(screen.queryByTestId("task-report")).not.toBeInTheDocument();
    expect(screen.getByText("Digest ready.")).toBeInTheDocument();
  });
});

describe("a one-step work line", () => {
  const command =
    "cd /home/exedev/tiny-agents-code/AshikNesin--tiny-agents/checkouts/main && pnpm install && pnpm test";

  it("leads with what the command does, then the whole command in monospace, with the step's icon and the full text on hover", () => {
    render(
      <ChatMessageView
        message={msg({
          toolCalls: [
            { id: "t1", name: "exec", args: { command }, status: "done", durationMs: 271 },
          ],
        })}
        {...base}
      />,
    );
    const work = screen.getByTestId("reply-work");
    const header = within(work).getAllByRole("button")[0];
    expect(header.querySelector('[data-slot="trace-icon"] svg')).not.toBeNull();
    const title = header.querySelector('[data-slot="trace-title"]')!;
    expect(title).toHaveAttribute("title", `Run pnpm install in main\n${command}`);
    expect(title).toHaveTextContent(`Run pnpm install in main ${command}`);
    expect(title.textContent).not.toMatch(/[“”]/);
    expect(within(title as HTMLElement).getByText(command)).toHaveClass("font-mono");
    expect(header).toHaveTextContent("271ms");
  });

  it("opens straight to the step's input and output, with no second row to click", () => {
    render(
      <ChatMessageView
        message={msg({
          toolCalls: [
            { id: "t1", name: "exec", args: { command }, status: "done", durationMs: 271 },
          ],
        })}
        {...base}
      />,
    );
    fireEvent.click(within(screen.getByTestId("reply-work")).getAllByRole("button")[0]);
    expect(document.querySelectorAll('[data-slot="trace-title"]')).toHaveLength(1);
    expect(screen.getByText("command")).toBeInTheDocument();
    expect(screen.queryByText("Thought")).not.toBeInTheDocument();
  });

  it("puts the reply's thought above its text, not inside a one-step line under it", () => {
    render(
      <ChatMessageView
        message={msg({
          text: "Let me look at your open tasks first.",
          reasoning: "The owner wants a status check.",
          toolCalls: [{ id: "t1", name: "list_tasks", args: { status: "todo" }, status: "done" }],
        })}
        {...base}
      />,
    );
    const [thought, step] = screen.getAllByTestId("reply-work");
    const text = screen.getByText("Let me look at your open tasks first.");
    expect(thought).toHaveTextContent("Thought");
    expect(step).not.toHaveTextContent("Thought");
    expect(thought.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(step).getByRole("button"));
    expect(within(step).getByText("status")).toBeInTheDocument();
  });
});

describe("multi-round narrated run and process timeline", () => {
  it("interleaves narrated rounds under a collapsible Worked for header and keeps only one copy button", () => {
    const [item] = chatTimeline(
      [
        msg({
          id: "r1",
          text: "Reading your Coolify memory.",
          createdAt: 1_000,
          toolCalls: [
            { id: "c1", name: "memory_search", args: {}, status: "done", durationMs: 400 },
          ],
        }),
        msg({
          id: "r2",
          text: "Submitting the New project modal.",
          createdAt: 15_000,
          toolCalls: [
            { id: "c2", name: "browser_click", args: {}, status: "done", durationMs: 500 },
            {
              id: "c3",
              name: "browser_fill",
              args: {},
              status: "error",
              output: "422 Unprocessable",
              durationMs: 600,
            },
          ],
        }),
        msg({
          id: "r3",
          text: "Owlee is running at https://owlee.nesin.io.",
          createdAt: 46_000,
        }),
      ],
      [],
    );
    if (item.kind !== "message") throw new Error("expected merged turn");
    render(<ChatMessageView message={item.message} {...base} />);

    const fold = screen.getByTestId("run-fold");
    expect(fold).toHaveTextContent("Worked for 45.0s");
    expect(fold).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Reading your Coolify memory.")).toBeInTheDocument();
    expect(screen.getByText("Submitting the New project modal.")).toBeInTheDocument();
    expect(document.querySelector('[data-slot="reply-card"]')).toHaveTextContent(
      "Owlee is running at https://owlee.nesin.io.",
    );
    expect(screen.getAllByRole("button", { name: "Copy message" })).toHaveLength(1);

    fireEvent.click(fold);
    expect(fold).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Reading your Coolify memory.")).not.toBeInTheDocument();
    expect(document.querySelector('[data-slot="reply-card"]')).toHaveTextContent(
      "Owlee is running at https://owlee.nesin.io.",
    );
  });

  it("shows a live Working for header while a multi-round turn is still streaming", () => {
    const now = Date.now();
    const [item] = chatTimeline(
      [
        msg({
          id: "r1",
          text: "Opening Coolify.",
          createdAt: now - 12_000,
          toolCalls: [{ id: "c1", name: "browser_navigate", args: {}, status: "done" }],
        }),
        msg({
          id: "live",
          text: "Selecting Docker Compose:",
          status: "streaming",
          createdAt: now - 2_000,
          toolCalls: [{ id: "c2", name: "browser_click", args: {}, status: "running" }],
        }),
      ],
      [],
    );
    if (item.kind !== "message") throw new Error("expected merged turn");
    render(<ChatMessageView message={item.message} {...base} />);

    const fold = screen.getByTestId("run-fold");
    expect(fold).toHaveTextContent(/Working for 1\ds/);
    expect(screen.getByText("Opening Coolify.")).toBeInTheDocument();
    expect(screen.getByText("Selecting Docker Compose:")).toBeInTheDocument();
  });

  it("keeps Working for live while a tool executes and keeps pending approvals visible when folded", () => {
    const now = Date.now();
    const [item] = chatTimeline(
      [
        msg({
          id: "r1",
          text: "Checked the server.",
          createdAt: now - 8_000,
          toolCalls: [{ id: "c1", name: "memory_search", args: {}, status: "done" }],
        }),
        msg({
          id: "r2",
          text: "Ready to run the deploy command.",
          status: "done",
          createdAt: now - 2_000,
          toolCalls: [
            {
              id: "c2",
              name: "run_command",
              args: { intent: "Deploy Owlee", command: "docker compose up -d" },
              status: "awaiting_approval",
              taskId: 99,
            },
          ],
        }),
      ],
      [],
    );
    if (item.kind !== "message") throw new Error("expected merged turn");
    render(
      <AppQueryProvider>
        <OwnerActionsProvider
          actions={{
            decideApproval: vi.fn(),
            answerQuestions: vi.fn(),
          }}
        >
          <ChatMessageView message={item.message} {...base} />
        </OwnerActionsProvider>
      </AppQueryProvider>,
    );

    const fold = screen.getByTestId("run-fold");
    fireEvent.click(fold);
    expect(fold).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByRole("button", { name: "Approve" })).toBeInTheDocument();
  });

  it("aligns grouped work rows with a leading icon, vertical connector lines, and an Error badge on failed steps", () => {
    render(
      <ChatMessageView
        message={msg({
          toolCalls: [
            { id: "c1", name: "browser_click", args: {}, status: "done", durationMs: 200 },
            {
              id: "c2",
              name: "browser_fill",
              args: {},
              status: "error",
              output: "failed",
              durationMs: 300,
            },
          ],
        })}
        {...base}
      />,
    );

    const work = screen.getByTestId("reply-work");
    const groupTrigger = within(work).getByRole("button", {
      name: /browser click and browser fill/,
    });
    expect(groupTrigger.querySelector('[data-slot="trace-icon"] svg')).not.toBeNull();

    fireEvent.click(groupTrigger);
    const steps = screen.getByTestId("work-steps");
    expect(steps.querySelectorAll('[data-line="true"]').length).toBeGreaterThan(0);
    expect(within(steps).getByText("Error")).toHaveAttribute("data-slot", "trace-badge");
  });
});
