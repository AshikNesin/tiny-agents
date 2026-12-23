/**
 * @vitest-environment jsdom
 *
 * The Transcript module shared by the live chat and Past chats: older pages
 * load from its page source only on the owner's own scrolling, one at a
 * time; and a Past chat (no owner actions) shows its waiting cards without
 * actions.
 */
import React, { useState } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render as renderBare,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { Transcript, type TranscriptPages } from "@/components/Transcript";
import { ChatScrollerProvider, ChatSessionTranscript } from "@/components/ChatSessionTranscript";
import { PastChatPane } from "../../../apps/web/src/core-plugins/past-chats/web/PastChatPane";
import { MessageScrollerProvider } from "@/components/ui/message-scroller";
import { LIVE_CHAT, PAST_CHAT } from "@/lib/chat-mode";
import type { ChatView } from "@/lib/chat-session";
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
    browserPlace: null,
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

function defineScrollGeometry(
  el: HTMLElement,
  initial: { scrollHeight: number; clientHeight: number; scrollTop?: number },
) {
  let currentHeight = initial.scrollHeight;
  let currentClient = initial.clientHeight;
  let currentTop = initial.scrollTop ?? 0;
  Object.defineProperty(el, "scrollHeight", {
    configurable: true,
    get: () => currentHeight,
  });
  Object.defineProperty(el, "clientHeight", {
    configurable: true,
    get: () => currentClient,
  });
  Object.defineProperty(el, "scrollTop", {
    configurable: true,
    get: () => currentTop,
    set: (next: number) => {
      currentTop = next;
    },
  });
  return {
    setScrollHeight: (next: number) => {
      currentHeight = next;
    },
    setClientHeight: (next: number) => {
      currentClient = next;
    },
  };
}

function jumpButton(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-slot="message-scroller-button"]')!;
}

describe("Jump to latest message button", () => {
  const noOlder: TranscriptPages = {
    hasMore: false,
    loadingOlder: false,
    loadOlder: () => undefined,
  };

  it("stays hidden at the bottom and within subpixel threshold, shows when scrolled up, and scrolls to bottom on click", async () => {
    render(
      <MemoryRouter>
        <MessageScrollerProvider autoScroll defaultScrollPosition="end">
          <Transcript
            botName="Engineer"
            timeline={chatTimeline([msg(1), msg(2), msg(3), msg(4)], [])}
            pages={noOlder}
          />
        </MessageScrollerProvider>
      </MemoryRouter>,
    );

    const scroller = document.querySelector<HTMLElement>('[data-slot="message-scroller"]')!;
    expect(scroller.className).toContain("relative");
    expect(scroller.className).toContain("flex-col");

    const vp = viewport();
    defineScrollGeometry(vp, { scrollHeight: 1200, clientHeight: 400, scrollTop: 800 });
    fireEvent.scroll(vp);

    const btn = jumpButton();
    expect(btn).toHaveAttribute("data-active", "false");
    expect(btn.closest("[inert]")).not.toBeNull();
    expect(btn.className).not.toContain("calc(50%-23rem)");

    vp.scrollTop = 793.5;
    fireEvent.scroll(vp);
    expect(btn).toHaveAttribute("data-active", "false");

    fireEvent.wheel(vp);
    vp.scrollTop = 250;
    fireEvent.scroll(vp);
    expect(btn).toHaveAttribute("data-active", "true");
    expect(btn.closest("[inert]")).toBeNull();

    fireEvent.click(btn);
    await waitFor(() => {
      expect(vp.scrollTop).toBe(800);
      expect(btn).toHaveAttribute("data-active", "false");
    });
  });

  it("reaches the expanded bottom when offscreen rows grow during a smooth jump in a past chat", async () => {
    render(
      <MemoryRouter>
        <ChatScrollerProvider mode={PAST_CHAT}>
          <Transcript
            botName="Engineer"
            timeline={chatTimeline([msg(1), msg(2), msg(3), msg(4)], [])}
            pages={noOlder}
          />
        </ChatScrollerProvider>
      </MemoryRouter>,
    );

    const vp = viewport();
    const geom = defineScrollGeometry(vp, {
      scrollHeight: 1200,
      clientHeight: 400,
      scrollTop: 100,
    });
    const scrollCalls: number[] = [];
    vp.scrollTo = ((options?: ScrollToOptions | number) => {
      const target = typeof options === "object" ? (options.top ?? 0) : (options ?? 0);
      scrollCalls.push(target);
      if (scrollCalls.length === 1) {
        vp.scrollTop = 600;
        geom.setScrollHeight(1800);
        fireEvent.scroll(vp);
      } else {
        vp.scrollTop = target;
        fireEvent.scroll(vp);
      }
    }) as typeof vp.scrollTo;

    fireEvent.wheel(vp);
    fireEvent.scroll(vp);
    const btn = jumpButton();
    expect(btn).toHaveAttribute("data-active", "true");

    fireEvent.click(btn);
    await waitFor(() => {
      expect(vp.scrollTop).toBe(1400);
      expect(btn).toHaveAttribute("data-active", "false");
    });
  });

  it("does not anchor a read chat to the top of a tall last message", () => {
    const messages = [msg(1), msg(2, { text: "Long concluding E2E report ".repeat(40) })];
    const readChat: ChatView & { loadOlder(): Promise<void> } = {
      messages,
      timeline: chatTimeline(messages, []),
      held: [],
      busy: false,
      waitingOnYou: false,
      working: false,
      typing: false,
      health: "live",
      hasMore: false,
      loadingOlder: false,
      unreadDividerId: null,
      isRead: () => true,
      loadOlder: async () => undefined,
    };

    const { unmount } = render(
      <MemoryRouter>
        <ChatScrollerProvider mode={LIVE_CHAT}>
          <ChatSessionTranscript
            bot={{ id: "b1", name: "Engineer" }}
            chat={readChat}
            mode={LIVE_CHAT}
          />
        </ChatScrollerProvider>
      </MemoryRouter>,
    );

    const anchorsInReadChat = document.querySelectorAll('[data-scroll-anchor="true"]');
    expect(anchorsInReadChat).toHaveLength(0);
    unmount();

    const unreadChat: ChatView & { loadOlder(): Promise<void> } = {
      ...readChat,
      unreadDividerId: "e2",
      isRead: (index) => index < 1,
    };

    render(
      <MemoryRouter>
        <ChatScrollerProvider mode={LIVE_CHAT}>
          <ChatSessionTranscript
            bot={{ id: "b1", name: "Engineer" }}
            chat={unreadChat}
            mode={LIVE_CHAT}
          />
        </ChatScrollerProvider>
      </MemoryRouter>,
    );

    const anchorsInUnreadChat = [
      ...document.querySelectorAll<HTMLElement>('[data-scroll-anchor="true"]'),
    ];
    expect(anchorsInUnreadChat.map((el) => el.dataset.messageId)).toEqual(["e1"]);
  });
});
