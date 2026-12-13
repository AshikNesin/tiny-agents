/**
 * @vitest-environment jsdom
 *
 * Assistant turn rendering (ChatMessageView). Regression for the empty reply
 * card: a tool-only turn (trace rows, no text) must not paint the reply-card
 * surface once settled.
 */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vite-plus/test";
import { ChatMessageView } from "@/components/ChatMessageView";
import type { ChatMessage } from "@/lib/chat-types";
import { ToolImageContext } from "@/lib/tool-images";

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

  it("folds the work into one quiet line above the answer, and opens to a list of steps", () => {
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
    expect(work).toHaveTextContent("Used list routines and list tasks (2 actions)");
    expect(work).toHaveTextContent("1 failed");
    expect(work).toHaveTextContent("1.5s");
    expect(screen.getByText("Two routines.")).toBeInTheDocument();
    expect(screen.queryByText("Thought")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Used list routines/ }));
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
    expect(screen.getByTestId("reply-work")).toHaveTextContent("list tasks “todo”");
    expect(screen.queryByTestId("work-steps")).not.toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "thinking…" })).not.toBeInTheDocument();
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
    fireEvent.click(screen.getByRole("button", { name: /^Used / }));
    const shots = screen.getAllByAltText("Screenshot");
    expect(shots).toHaveLength(2);
    expect(shots[1]).toHaveAttribute("src", "/api/v1/bots/b1/tool-images/s1");
    expect(screen.getByTitle("Open screenshot")).toHaveAttribute(
      "href",
      "/api/v1/bots/b1/tool-images/s1",
    );
  });
});
