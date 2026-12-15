/**
 * @vitest-environment jsdom
 *
 * The Transcript module shared by the live chat and Past chats: older pages
 * load from its page source only on the owner's own scrolling, one at a
 * time; and a Past chat (no owner actions) shows its waiting cards without
 * actions.
 */
import React, { useState } from "react";
import { act, cleanup, fireEvent, render as renderBare, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { Transcript, type TranscriptPages } from "@/components/Transcript";
import { PastChatPane } from "@/components/PastChatPane";
import { MessageScrollerProvider } from "@/components/ui/message-scroller";
import type {
  Bot,
  CapabilityList,
  PastChatList,
  PastChatView,
} from "../../../apps/web/src/shared/api/bots";
import { fakeApi } from "../fakes/api";
import { chatTimeline } from "@/lib/chat-timeline";
import type { ChatMessage } from "@/lib/chat-types";
import { AppQueryProvider } from "../query-provider";

const render = (ui: React.ReactElement) => renderBare(ui, { wrapper: AppQueryProvider });

vi.mock("streamdown", () => ({
  Streamdown: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));

afterEach(() => cleanup());

const msg = (n: number, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id: `e${n}`,
  role: n % 2 ? "user" : "assistant",
  text: `message ${n}`,
  status: "done",
  createdAt: Date.UTC(2026, 9, 30, 12, n),
  ...extra,
});

function PagedTranscript({ loadOlder }: { loadOlder: (before: string) => Promise<ChatMessage[]> }) {
  const [pages, setPages] = useState({ messages: [msg(3), msg(4)], hasMore: true });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const source: TranscriptPages = {
    hasMore: pages.hasMore,
    loadingOlder,
    loadOlder: async () => {
      setLoadingOlder(true);
      const older = await loadOlder(pages.messages[0].id);
      setPages((current) => ({ messages: [...older, ...current.messages], hasMore: false }));
      setLoadingOlder(false);
    },
  };
  return (
    <MessageScrollerProvider>
      <Transcript botName="Chief" timeline={chatTimeline(pages.messages, [])} pages={source} />
    </MessageScrollerProvider>
  );
}

function viewport(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-slot="message-scroller-viewport"]')!;
}

describe("Transcript paging", () => {
  it("loads the page above only after the owner scrolls, once, and renders it in order", async () => {
    let resolve!: (older: ChatMessage[]) => void;
    const loadOlder = vi.fn(
      () =>
        new Promise<ChatMessage[]>((r) => {
          resolve = r;
        }),
    );
    render(<PagedTranscript loadOlder={loadOlder} />);
    expect(screen.getByTestId("older-messages")).toHaveTextContent("Earlier messages");

    fireEvent.scroll(viewport());
    expect(loadOlder).not.toHaveBeenCalled();

    fireEvent.wheel(viewport());
    expect(loadOlder).toHaveBeenCalledTimes(1);
    expect(loadOlder).toHaveBeenCalledWith("e3");
    expect(await screen.findByText("Loading earlier messages…")).toBeInTheDocument();

    fireEvent.scroll(viewport());
    fireEvent.wheel(viewport());
    expect(loadOlder).toHaveBeenCalledTimes(1);

    await act(async () => resolve([msg(1), msg(2)]));
    expect(screen.queryByTestId("older-messages")).toBeNull();
    const texts = screen.getAllByText(/^message \d$/).map((el) => el.textContent);
    expect(texts).toEqual(["message 1", "message 2", "message 3", "message 4"]);
  });

  it("shows the empty slot only when there is nothing to show", () => {
    const pages: TranscriptPages = {
      hasMore: false,
      loadingOlder: false,
      loadOlder: () => undefined,
    };
    render(
      <MessageScrollerProvider>
        <Transcript botName="Chief" timeline={[]} pages={pages} empty={<p>Say hi</p>} />
      </MessageScrollerProvider>,
    );
    expect(screen.getByText("Say hi")).toBeInTheDocument();
  });
});

function StaticTranscript({ messages }: { messages: ChatMessage[] }) {
  const pages: TranscriptPages = {
    hasMore: false,
    loadingOlder: false,
    loadOlder: () => undefined,
  };
  return (
    <MemoryRouter>
      <MessageScrollerProvider>
        <Transcript botName="Researcher" timeline={chatTimeline(messages, [])} pages={pages} />
      </MessageScrollerProvider>
    </MemoryRouter>
  );
}

const answeredAsk = {
  id: "ask",
  name: "ask_owner",
  args: {},
  status: "done" as const,
  taskId: 5,
  questions: [{ question: "Which stack?" }],
  answers: [{ selected: ["React"] }],
};

describe("Answered questions in the transcript", () => {
  it("keeps the asked row when task reports land before the bot's next reply", () => {
    render(
      <StaticTranscript
        messages={[
          msg(1, { text: "/ask" }),
          msg(2, { text: "", toolCalls: [answeredAsk] }),
          msg(4, {
            text: "**Find desks**\n\nThree desks",
            posted: true,
            requestId: "task:t1:report:e3",
          }),
          msg(6, { text: "Thanks, going with React." }),
        ]}
      />,
    );
    expect(screen.getByText("Asked you a question")).toBeInTheDocument();
    expect(screen.getByText("Find desks")).toBeInTheDocument();
    expect(screen.getByText("Thanks, going with React.")).toBeInTheDocument();
  });

  it("draws the asked row above the reply it led to", () => {
    render(
      <StaticTranscript
        messages={[
          msg(1, { text: "/ask" }),
          msg(2, { text: "", toolCalls: [answeredAsk] }),
          msg(4, { text: "Going with React." }),
        ]}
      />,
    );
    const asked = screen.getByText("Asked you a question");
    const reply = screen.getByText("Going with React.");
    expect(asked.compareDocumentPosition(reply) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("Copy and time under messages on a touch screen", () => {
  const hiddenOnTouch = () =>
    [...document.querySelectorAll('[data-slot="message-meta"]')].map((el) =>
      el.classList.contains("pointer-coarse:hidden"),
    );

  it("shows only under the newest message, and under one the owner taps", () => {
    render(<StaticTranscript messages={[msg(1), msg(2), msg(3)]} />);
    expect(hiddenOnTouch()).toEqual([true, true, false]);
    fireEvent.click(screen.getByText("message 1"));
    expect(hiddenOnTouch()).toEqual([false, true, false]);
    fireEvent.click(screen.getByText("message 1"));
    expect(hiddenOnTouch()).toEqual([true, true, false]);
  });
});

describe("Past chat transcript", () => {
  const bot: Bot = {
    id: "b1",
    conversationId: "c2",
    name: "Chief",
    description: "",
    systemPrompt: "",
    modelId: "m",
    lastReadAt: null,
    lastActivityAt: "2026-10-30T01:00:00.000Z",
    lastMessagePreview: null,
    toolPermissions: {},
    skillIds: [],
    connectionIds: [],
    memoryEnabled: true,
    autoReview: false,
    autonomy: "prepare",
    yoloByDefault: false,
    browserProfile: "shared",
    pinnedAt: null,
    isDefault: false,
    guestIds: [],
    chatStartedAt: "2026-10-30T00:00:00.000Z",
    memoryCapturedThrough: null,
    connectionCapabilities: [],
    createdAt: "2026-10-30T00:00:00.000Z",
    updatedAt: "2026-10-30T00:00:00.000Z",
  };

  it("renders a waiting approval and Question without actions", async () => {
    const view: PastChatView = {
      chat: {
        id: "chat-1",
        title: "Old chat",
        startedAt: "2026-10-30T00:00:00.000Z",
        endedAt: "2026-10-30T01:00:00.000Z",
        lastMessagePreview: null,
        messageCount: 2,
      },
      state: {
        messages: [
          msg(1),
          msg(2, {
            toolCalls: [
              {
                id: "t1",
                name: "delete_task",
                args: {},
                status: "awaiting_approval",
                taskId: 7,
              },
              {
                id: "t2",
                name: "ask_owner",
                args: {},
                status: "awaiting_answer",
                taskId: 8,
                questions: [{ question: "Which one?" }],
              },
            ],
          }),
        ],
        hasMore: false,
        busy: false,
        queued: [],
      },
      runs: [],
    };
    const api = fakeApi();
    api.get("/capabilities", (): CapabilityList => ({ capabilities: [] }));
    api.get("/bots/b1/chats", (): PastChatList => ({ chats: [] }));
    api.get("/bots/b1/chats/chat-1", () => view);
    render(
      <ConfirmProvider>
        <MemoryRouter initialEntries={["/chats/b1/past/chat-1"]}>
          <Routes>
            <Route
              path="/chats/b1/past/chat-1"
              element={<PastChatPane bot={bot} chatId="chat-1" />}
            />
          </Routes>
        </MemoryRouter>
      </ConfirmProvider>,
    );
    expect(await screen.findByText("message 1")).toBeInTheDocument();
    expect(document.querySelector('[data-waiting="approval:7"]')).toBeNull();
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByTestId("question-card")).toBeNull();
    expect(screen.getAllByText(/not answered/).length).toBeGreaterThanOrEqual(1);
  });
});
