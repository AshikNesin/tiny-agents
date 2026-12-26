/**
 * @vitest-environment jsdom
 *
 * Chat composer/UX: mobile Enter inserts a newline instead of sending
 * (issue #1), one Stop/Send action button, Escape stops, per-bot drafts,
 * and the header's New chat and Past chats. The transcript renders the chat view: the
 * "New messages" divider (issue #3), the centred empty state, the typing line,
 * Echoes and held messages; what the view says when is tested on the pure
 * session (chat-session.test.ts). The bot stream is a fake (fakes/sse.ts),
 * so no server is involved.
 */
import React from "react";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { BrowserRouter } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui/provider";
import { ChatPane } from "@/components/ChatPane";
import { useBotsStore } from "@/store/bots";
import { chatSessions } from "@/store/chats";
import type { Bot, SendMessageBody } from "../../../apps/web/src/shared/api/bots";
import type { CatalogModel } from "../../../apps/web/src/shared/api/models";
import type { ChatMessage } from "@/lib/chat-types";
import { botStream, flushSse } from "../fakes/sse";
import { ApiFailure } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";
import { chatBackend } from "./chat-backend";
import { signedInAs, viewerLoaded } from "../fakes/viewer";
import type { FeaturesData } from "../../../apps/web/src/shared/api/options";
import type { StoredUpload } from "../../../apps/web/src/shared/api/uploads";
import { ShellProvider } from "@groot/shell/lib/shell-config";
import { NavButton } from "@/components/shell/NavButton";

let api: ReturnType<typeof chatBackend>;

const model: CatalogModel = {
  id: "test-model",
  name: "Test Model",
  providerId: "faux",
  providerName: "Faux",
  providerKind: "faux",
  upstreamId: "test-model",
  type: "chat",
  maxOutputTokens: 16_384,
  enabled: true,
  available: true,
  reasoning: false,
  contextWindow: 128000,
  vision: false,
};

const HOST: Bot = {
  id: "host",
  conversationId: "c1",
  name: "Host Bot",
  description: "",
  systemPrompt: "",
  modelId: "test-model",
  lastReadAt: null,
  lastActivityAt: new Date().toISOString(),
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
  chatStartedAt: new Date().toISOString(),
  memoryCapturedThrough: null,
  connectionCapabilities: [],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

function seedStore(opts: { lastReadAt?: string | null } = {}) {
  useBotsStore.setState({
    bots: [
      {
        ...HOST,
        unread: false,
        replying: false,
        approvals: 0,
        questions: 0,
        pinnedAt: null,
        isDefault: false,
        lastReadAt: opts.lastReadAt ?? null,
      },
    ],
    canAnswer: true,
    fullBots: {},
  });
  chatSessions.store.setState({ sessions: {} });
}

const done = (id: string, role: ChatMessage["role"], text: string, createdAt: number) =>
  ({ id, role, text, status: "done", createdAt }) satisfies ChatMessage;

function snapshot(messages: ChatMessage[], busy = false) {
  botStream("host").send({
    type: "snapshot",
    state: { messages, busy, queued: [] },
  });
}

async function renderPane(bot: Bot = HOST, { toasts = false } = {}) {
  const pane = <ChatPane bot={bot} models={[model]} canAnswer onEditBot={() => {}} />;
  render(
    <AppQueryProvider>
      <BrowserRouter>
        <ShellProvider config={{ navButton: <NavButton /> }}>
          {toasts ? <GrootUIProvider>{pane}</GrootUIProvider> : pane}
        </ShellProvider>
      </BrowserRouter>
    </AppQueryProvider>,
  );
  await viewerLoaded(api);
  return screen.getByRole("textbox") as HTMLTextAreaElement;
}

const user = userEvent.setup();
const sends = () => api.sent<SendMessageBody>("POST", "/bots/host/messages");
const aborts = () => api.sent("POST", "/bots/host/abort");

beforeEach(() => {
  api = chatBackend(HOST);
  signedInAs(api, "owner");
  localStorage.clear();
});

describe("ChatPane composer — Enter behavior by pointer type", () => {
  it("sends on Enter with a fine (desktop) pointer", async () => {
    seedStore();
    const composer = await renderPane();
    await user.type(composer, "hello desktop{Enter}");
    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(composer.value).toBe("");
  });

  it("inserts a newline on Enter with a coarse (touch) pointer and sends only via the button", async () => {
    seedStore();
    const listeners: Array<(e: { matches: boolean }) => void> = [];
    const mediaLike = {
      matches: false,
      media: "(pointer: coarse)",
      onchange: null,
      addListener: (l: (e: { matches: boolean }) => void) => listeners.push(l),
      removeListener: () => undefined,
      addEventListener: (_: string, l: (e: { matches: boolean }) => void) => listeners.push(l),
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    };
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        ...mediaLike,
        matches: query === "(pointer: coarse)",
      })),
    );
    try {
      const composer = await renderPane();
      await user.type(composer, "hello mobile{Enter}second line");
      expect(sends()).toHaveLength(0);
      expect(composer.value).toBe("hello mobile\nsecond line");

      await user.click(screen.getByRole("button", { name: "Send message" }));
      await waitFor(() => expect(sends()).toHaveLength(1));
      expect(sends()[0]!.body.text).toBe("hello mobile\nsecond line");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("names what the busy composer's three buttons do on a touch screen", async () => {
    seedStore();
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(pointer: coarse)",
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      })),
    );
    try {
      await renderPane();
      snapshot([done("e1", "user", "hi", 1_000)], false);
      expect(screen.queryByTestId("composer-busy-legend")).toBeNull();
      snapshot([done("e1", "user", "hi", 1_000)], true);
      expect(await screen.findByTestId("composer-busy-legend")).toHaveTextContent(
        "adds to this reply · sends after it · stops it",
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("ChatPane transcript", () => {
  it("draws the New messages divider above the first reply that arrived while away", async () => {
    seedStore({ lastReadAt: new Date(1_500).toISOString() });
    await renderPane();
    snapshot([
      done("u1", "user", "read question", 1_000),
      done("a1", "assistant", "first unread reply", 2_000),
      done("a2", "assistant", "second unread reply", 3_000),
    ]);
    await flushSse();
    const divider = screen.getByTestId("unread-divider");
    expect(divider).toHaveTextContent("New messages");
    expect(divider.nextElementSibling).toHaveAttribute("data-message-id", "a1");
  });

  it("waits for the first snapshot, then centres the composer under the bot's name", async () => {
    seedStore();
    await renderPane({ ...HOST, description: "Plans trips" });
    expect(screen.queryByTestId("chat-intro")).toBeNull();
    expect(screen.queryByText(/reconnecting/i)).toBeNull();
    snapshot([]);
    const intro = await screen.findByTestId("chat-intro");
    expect(within(intro).getByRole("heading", { level: 2, name: "Host Bot" })).toBeInTheDocument();
    expect(within(intro).getByText("Plans trips")).toBeInTheDocument();
    expect(intro.querySelector('[data-slot="bot-avatar"]')).toBeNull();
    expect(screen.getByPlaceholderText("Message Host Bot")).toBeInTheDocument();
  });

  it("drops the intro once the chat has a message", async () => {
    seedStore();
    await renderPane();
    snapshot([]);
    await screen.findByTestId("chat-intro");
    snapshot([done("u1", "user", "hi", 1_000)]);
    await waitFor(() => expect(screen.queryByTestId("chat-intro")).toBeNull());
    expect(screen.getByText("hi")).toBeVisible();
  });

  it("shows typing dots until the reply's first token arrives", async () => {
    seedStore();
    await renderPane();
    snapshot([done("u1", "user", "hi", 1_000)], true);
    await flushSse();
    expect(screen.getByTestId("typing-indicator")).toBeInTheDocument();
    botStream("host").send({
      type: "upsert",
      message: {
        id: "a1",
        role: "assistant",
        text: "Hel",
        status: "streaming",
        createdAt: 2_000,
      },
    });
    await flushSse();
    expect(screen.queryByTestId("typing-indicator")).toBeNull();
  });

  it("draws an Echo in the transcript and a held message over the composer, with its cancel", async () => {
    seedStore();
    let accept: () => void = () => undefined;
    api.post(
      "/bots/host/messages",
      () => new Promise((resolve) => (accept = () => resolve({ submitted: true }))),
    );
    const composer = await renderPane();
    snapshot([done("u1", "user", "hi", 1_000)], true);
    await flushSse();
    await user.type(composer, "also this{Enter}");
    expect(
      await screen.findByText("also this", {
        ignore: "textarea, script, style",
      }),
    ).toBeInTheDocument();
    expect(composer.value).toBe("");
    expect(screen.queryByTestId("queued-bubble")).toBeNull();

    const requestId = sends()[0]!.body.requestId;
    botStream("host").send({
      type: "queued",
      items: [{ requestId, mode: "steer", text: "also this" }],
    });
    await flushSse();
    const row = screen.getByTestId("queued-bubble");
    expect(row).toHaveAttribute("data-mode", "steer");
    expect(row).toHaveTextContent("Steeringalso this");
    await user.click(screen.getByRole("button", { name: "Cancel this message" }));
    expect(api.sent("DELETE", `/bots/host/messages/${requestId}`)).toHaveLength(1);

    await act(async () => accept());
    await waitFor(() => expect(composer.value).toBe(""));
  });
});

describe("ChatPane composer — one action button", () => {
  async function renderBusy(busy: boolean) {
    seedStore();
    const composer = await renderPane();
    snapshot([done("u1", "user", "hi", 1_000)], busy);
    await flushSse();
    return composer;
  }

  it("shows only Stop while replying with nothing typed, and Steer once text is typed", async () => {
    const composer = await renderBusy(true);
    expect(screen.getByRole("button", { name: "Stop generating" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /send message|steer the reply/i })).toBeNull();

    await user.type(composer, "also this");
    expect(screen.getByRole("button", { name: "Steer the reply" })).toBeEnabled();
  });

  it("keeps Stop at hand beside Steer and Queue while text is typed during a reply", async () => {
    const composer = await renderBusy(true);
    await user.type(composer, "also this");

    expect(screen.getByRole("button", { name: "Steer the reply" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Queue for after this reply" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Stop generating" }));
    expect(aborts()).toHaveLength(1);
    expect(composer.value).toBe("also this");
  });

  it("queues a message for after the reply with Alt+Enter", async () => {
    const composer = await renderBusy(true);
    await user.type(composer, "then do this{Alt>}{Enter}{/Alt}");

    await waitFor(() => expect(sends()).toHaveLength(1));
    expect(sends()[0]!.body).toMatchObject({ text: "then do this", whenBusy: "followUp" });
  });

  it("says a message sent while an approval waits goes out once you answer, not that it steers", async () => {
    seedStore();
    await renderPane();
    botStream("host").send({
      type: "snapshot",
      state: {
        messages: [
          {
            id: "e1",
            role: "assistant",
            text: "",
            status: "streaming",
            createdAt: 1_000,
            toolCalls: [
              {
                id: "c1",
                name: "pay_invoice",
                args: { amount: 120 },
                status: "awaiting_approval",
                taskId: 3,
              },
            ],
          },
        ],
        busy: true,
        queued: [{ requestId: "req-s1", mode: "steer", text: "use the work card" }],
      },
    });
    const row = await screen.findByTestId("queued-bubble");
    expect(row).toHaveTextContent("After you answeruse the work card");
    expect(row).not.toHaveTextContent("Steering");
  });

  it("takes a queued message back into the composer to edit it", async () => {
    const composer = await renderBusy(true);
    botStream("host").send({
      type: "queued",
      items: [{ requestId: "req-q1", mode: "followUp", text: "book the window seat" }],
    });
    const row = await screen.findByTestId("queued-bubble");
    expect(row).toHaveAttribute("data-mode", "followUp");
    expect(row).toHaveTextContent("Queuedbook the window seat");

    await user.click(screen.getByRole("button", { name: "Edit queued message" }));

    expect(api.sent("DELETE", "/bots/host/messages/req-q1")).toHaveLength(1);
    await waitFor(() => expect(composer.value).toBe("book the window seat"));
  });

  it("shows only Send when idle", async () => {
    await renderBusy(false);
    expect(screen.getByRole("button", { name: "Send message" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Stop generating" })).toBeNull();
  });

  it("stops the reply on Escape and shows the stop as pending until the run ends", async () => {
    const composer = await renderBusy(true);
    composer.focus();
    await user.keyboard("{Escape}");
    expect(aborts()).toHaveLength(1);
    expect(await screen.findByRole("button", { name: "Stopping" })).toBeDisabled();

    await user.keyboard("{Escape}");
    expect(aborts()).toHaveLength(1);
  });

  it("keeps an unsent draft per bot across remounts and clears it on send", async () => {
    seedStore();
    const composer = await renderPane();
    await user.type(composer, "half-written thought");
    cleanup();

    const other = {
      ...HOST,
      id: "other",
      conversationId: "c2",
      name: "Other Bot",
    };
    const otherComposer = await renderPane(other);
    expect(otherComposer.value).toBe("");
    await user.type(otherComposer, "a different thought");
    cleanup();

    const again = await renderPane();
    expect(again.value).toBe("half-written thought");
    await user.type(again, "{Enter}");
    await waitFor(() => expect(sends()).toHaveLength(1));
    cleanup();

    expect((await renderPane()).value).toBe("");
    cleanup();
    expect((await renderPane(other)).value).toBe("a different thought");
  });

  it("gives a refused message back as the draft even when the chat was left before the refusal", async () => {
    seedStore();
    let refuse: (reason: Error) => void = () => undefined;
    api.post("/bots/host/messages", () => new Promise((_resolve, reject) => (refuse = reject)));
    const composer = await renderPane();
    await user.type(composer, "do not lose me{Enter}");
    await waitFor(() => expect(sends()).toHaveLength(1));
    cleanup();

    await act(async () => refuse(new ApiFailure(500, "The bot is not reachable")));

    const again = await renderPane();
    await waitFor(() => expect(again.value).toBe("do not lose me"));
  });

  it("queues messages sent offline as Echoes with the box clear, and gives a refused one back once online", async () => {
    seedStore();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      api.post("/uploads", () => ({
        ref: {
          uploadId: "u1",
          kind: "file",
          name: "notes.txt",
          mimeType: "text/plain",
          size: 5,
        },
      }));
      api.post("/bots/host/messages", (request) => {
        if (!navigator.onLine) throw new TypeError("Failed to fetch");
        if ((request.body as SendMessageBody).text === "first") {
          throw new ApiFailure(409, "The bot is busy");
        }
        return { submitted: true };
      });
      const composer = await renderPane();

      await user.upload(
        screen.getByLabelText("Attach files"),
        new File(["notes"], "notes.txt", { type: "text/plain" }),
      );
      await waitFor(() => expect(api.sent("POST", "/uploads")).toHaveLength(1));
      await user.type(composer, "first{Enter}");
      expect(
        await screen.findByText("first", { ignore: "textarea, script, style" }),
      ).toBeInTheDocument();
      await waitFor(() => expect(composer.value).toBe(""));
      expect(screen.queryByTestId("staged-strip")).toBeNull();
      await user.type(composer, "second{Enter}");
      expect(
        await screen.findByText("second", {
          ignore: "textarea, script, style",
        }),
      ).toBeInTheDocument();
      await waitFor(() => expect(composer.value).toBe(""));
      expect(sends().map((sent) => sent.body.text)).toEqual(["first", "second"]);

      await user.type(composer, "typed since");
      online.mockReturnValue(true);
      await act(async () => window.dispatchEvent(new Event("online")));

      await waitFor(() => expect(composer.value).toBe("first\n\ntyped since"));
      expect(screen.getByTestId("staged-strip")).toHaveTextContent("notes.txt");
      expect(sends().map((sent) => sent.body.text)).toEqual(["first", "second", "first", "second"]);
      expect(sends()[2]!.body.attachments).toEqual(["u1"]);
    } finally {
      online.mockRestore();
    }
  });

  it("puts a refused queued message back only after a newer send in flight is accepted, so the newer one is not left to send twice", async () => {
    seedStore();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      let accept: (value: { submitted: true }) => void = () => undefined;
      api.post("/bots/host/messages", (request) => {
        if (!navigator.onLine) throw new TypeError("Failed to fetch");
        const { text } = request.body as SendMessageBody;
        if (text === "first") throw new ApiFailure(409, "The bot is busy");
        return new Promise<{ submitted: true }>((resolve) => (accept = resolve));
      });
      const composer = await renderPane();

      await user.type(composer, "first{Enter}");
      await waitFor(() => expect(composer.value).toBe(""));
      online.mockReturnValue(true);
      await user.type(composer, "newer{Enter}");
      await waitFor(() =>
        expect(sends().map((sent) => sent.body.text)).toEqual(["first", "newer"]),
      );
      await act(async () => window.dispatchEvent(new Event("online")));
      await waitFor(() =>
        expect(sends().map((sent) => sent.body.text)).toEqual(["first", "newer", "first"]),
      );

      await act(async () => accept({ submitted: true }));

      await waitFor(() => expect(composer.value).toBe("first"));
    } finally {
      online.mockRestore();
    }
  });
});

describe("ChatPane header", () => {
  it("keeps the header to the menu, the bot menu, reset context and live view", async () => {
    seedStore();
    api.get("/features", (): FeaturesData => ({
      features: {
        sandbox: false,
        browser: true,
        computer: false,
        webSearch: false,
        voice: false,
        voiceCalls: false,
      },
      switches: [],
      plugins: [],
      sandboxPlaces: [],
      browserPlaces: [],
      botBrowserPlaces: [],
    }));
    await renderPane({ ...HOST, description: "Plans trips" });
    const header = screen.getByRole("banner");
    await within(header).findByRole("button", { name: "Open live view" });
    expect(within(header).getByRole("button", { name: "Host Bot menu" })).toBeInTheDocument();
    expect(
      within(header)
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label")),
    ).toEqual(["Open menu", "Host Bot menu", "Reset context", "Open live view"]);
    expect(within(header).queryByText("Test Model")).toBeNull();
    expect(within(header).queryByText("Plans trips")).toBeNull();
  });

  it("opens Bot settings from the bot menu, which has no YOLO row", async () => {
    seedStore();
    const onEditBot = vi.fn();
    render(
      <AppQueryProvider>
        <BrowserRouter>
          <ChatPane bot={HOST} models={[model]} canAnswer onEditBot={onEditBot} />
        </BrowserRouter>
      </AppQueryProvider>,
    );
    await user.click(await screen.findByRole("button", { name: "Host Bot menu" }));
    expect(screen.queryByTestId("yolo-toggle")).toBeNull();
    await user.click(await screen.findByRole("menuitem", { name: "Bot settings" }));
    expect(onEditBot).toHaveBeenCalledOnce();
  });

  it("has no YOLO toggle in the composer, and names the model as plain text", async () => {
    seedStore();
    await renderPane();
    snapshot([]);
    expect(screen.queryByRole("button", { name: "YOLO" })).toBeNull();
    expect(screen.queryByTestId("yolo-chip")).toBeNull();
    expect(screen.getByTestId("composer-model")).toHaveTextContent("Test Model");
    expect(document.body.textContent).not.toMatch(/yolo/i);
  });

  it("switches the bot's model from the composer", async () => {
    seedStore();
    const other = { ...model, id: "other-model", name: "Other Model" };
    useBotsStore.setState({ models: [model, other] });
    api.patch("/bots/host", (): Bot => ({ ...HOST, modelId: "other-model" }));
    render(
      <AppQueryProvider>
        <BrowserRouter>
          <ChatPane bot={HOST} models={[model, other]} canAnswer onEditBot={() => {}} />
        </BrowserRouter>
      </AppQueryProvider>,
    );
    await viewerLoaded(api);
    await user.click(await screen.findByTestId("composer-model"));
    await user.click(await screen.findByRole("option", { name: /Other Model/ }));
    await waitFor(() =>
      expect(api.sent("PATCH", "/bots/host").map((request) => request.body)).toEqual([
        { modelId: "other-model" },
      ]),
    );
  });

  it("resets context from the header once the chat has messages and renders the reset divider", async () => {
    seedStore();
    api.post("/bots/host/reset-context", (): Bot => HOST);
    await renderPane();
    snapshot([]);
    const reset = screen.getByRole("button", { name: "Reset context" });
    expect(reset).toBeDisabled();
    const prior = [done("e1", "user", "hi", 1_000), done("e2", "assistant", "hello", 2_000)];
    snapshot(prior);
    await waitFor(() => expect(reset).toBeEnabled());
    await user.click(reset);
    await waitFor(() => expect(api.sent("POST", "/bots/host/reset-context")).toHaveLength(1));

    const resetAt = Date.parse("2026-04-10T14:30:00.000Z");
    snapshot([
      ...prior,
      {
        id: "e3",
        role: "marker",
        marker: "reset",
        text: "Context reset",
        status: "done",
        createdAt: resetAt,
      },
    ]);
    const divider = await screen.findByTestId("context-reset-divider");
    expect(divider).toHaveTextContent("Context reset");
    expect(divider).toHaveTextContent("2:30 PM");
    expect(reset).toBeDisabled();
  });

  it("says the context was reset, and Undo goes back to before the reset", async () => {
    seedStore();
    api.post("/bots/host/reset-context", (): Bot => HOST);
    api.post("/bots/host/rewind", (): Bot => HOST);
    await renderPane(HOST, { toasts: true });
    const prior = [done("e1", "user", "hi", 1_000), done("e2", "assistant", "hello", 2_000)];
    snapshot(prior);
    const reset = screen.getByRole("button", { name: "Reset context" });
    await waitFor(() => expect(reset).toBeEnabled());
    await user.click(reset);
    snapshot([
      ...prior,
      { id: "e3", role: "marker", marker: "reset", text: "", status: "done", createdAt: 3_000 },
    ]);

    expect(
      await screen.findByText("The bot no longer sees the messages above the line."),
    ).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(api.sent("POST", "/bots/host/rewind").map((request) => request.body)).toEqual([
        { at: "e3" },
      ]),
    );
  });

  it("resets context via /clear in the composer", async () => {
    seedStore();
    api.post("/bots/host/reset-context", (): Bot => HOST);
    await renderPane();
    snapshot([done("e1", "user", "hi", 1_000), done("e2", "assistant", "hello", 2_000)]);
    const box = screen.getByRole("textbox");
    await user.type(box, "/cl");
    const option = await screen.findByRole("option", { name: /\/clear/ });
    await user.click(option);
    await waitFor(() => expect(api.sent("POST", "/bots/host/reset-context")).toHaveLength(1));
    expect(api.sent("POST", "/bots/host/messages")).toHaveLength(0);
    expect(box).toHaveValue("");
  });

  it("stops a running reply and then resets context when /clear is sent mid-reply", async () => {
    seedStore();
    let calls = 0;
    api.post("/bots/host/reset-context", (): Bot => {
      calls += 1;
      if (calls === 1) throw new ApiFailure(409, "Stop the reply before resetting context.");
      return HOST;
    });
    const composer = await renderPane();
    snapshot([done("e1", "user", "hi", 1_000)], true);
    await user.type(composer, "/clear{Enter}");

    await waitFor(() => expect(api.sent("POST", "/bots/host/reset-context")).toHaveLength(2), {
      timeout: 3_000,
    });
    expect(api.sent("POST", "/bots/host/abort")).toHaveLength(1);
    expect(api.sent("POST", "/bots/host/messages")).toHaveLength(0);
    expect(screen.queryByText("Could not reset context")).toBeNull();
    expect(composer).toHaveValue("");
  });

  it("puts a message queued behind the reply back in the box when /clear resets context", async () => {
    seedStore();
    api.post("/bots/host/reset-context", (): Bot => HOST);
    const composer = await renderPane();
    snapshot([done("e1", "user", "hi", 1_000)], true);
    botStream("host").send({
      type: "queued",
      items: [{ requestId: "req-q1", mode: "followUp", text: "then mention green tea" }],
    });
    await screen.findByTestId("queued-bubble");
    await user.type(composer, "/clear{Enter}");

    await waitFor(() => expect(api.sent("POST", "/bots/host/reset-context")).toHaveLength(1));
    expect(api.sent("DELETE", "/bots/host/messages/req-q1")).toHaveLength(1);
    await waitFor(() => expect(composer).toHaveValue("then mention green tea"));
  });

  it("moves a bot whose model left the catalog to the default model in one tap", async () => {
    seedStore();
    useBotsStore.setState({ defaultModel: "test-model" });
    const gone = { ...HOST, modelId: "retired-model" };
    api.patch("/bots/host", (): Bot => ({ ...HOST, modelId: "test-model" }));
    await renderPane(gone);
    expect(screen.getByText("retired-model is no longer in the model catalog")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Use the default model" }));
    await waitFor(() =>
      expect(api.sent("PATCH", "/bots/host").map((request) => request.body)).toEqual([
        { modelId: "test-model" },
      ]),
    );
  });

  it("deletes an upload that lands after the chat was left, since nothing can send it", async () => {
    seedStore();
    let land: (value: StoredUpload) => void = () => undefined;
    api.post("/uploads", () => new Promise<StoredUpload>((resolve) => (land = resolve)));
    api.delete("/uploads/:id", () => ({ deleted: true }));
    await renderPane();
    snapshot([]);

    await user.upload(
      screen.getByLabelText("Attach files"),
      new File(["notes"], "notes.txt", { type: "text/plain" }),
    );
    await waitFor(() => expect(api.sent("POST", "/uploads")).toHaveLength(1));
    cleanup();
    await act(async () =>
      land({
        ref: {
          uploadId: "u1",
          kind: "file",
          name: "notes.txt",
          mimeType: "text/plain",
          size: 5,
        },
      }),
    );

    await waitFor(() => expect(api.sent("DELETE", "/uploads/u1")).toHaveLength(1));
  });
});

describe("ChatPane — jumping to a message found in the palette", () => {
  it("loads earlier pages until the message is there, tints it, and drops ?message", async () => {
    seedStore();
    const t = Date.now() - 60_000;
    api.get("/bots/host/messages", (request) => {
      expect(request.query.get("before")).toBe("e3");
      return {
        messages: [
          done("e1", "user", "Which ferry should we take?", t),
          done("e2", "assistant", "The 6:20 ferry from Port Blair.", t + 1),
        ],
        hasMore: false,
      };
    });
    window.history.pushState({}, "", "/chats/host?message=e2");
    await renderPane();
    botStream("host").send({
      type: "snapshot",
      state: {
        messages: [done("e3", "user", "Thanks", t + 2), done("e4", "assistant", "Echo", t + 3)],
        busy: false,
        queued: [],
        hasMore: true,
      },
    });

    const reply = await screen.findByText("The 6:20 ferry from Port Blair.");
    await waitFor(() =>
      expect(reply.closest("[data-message-id]")).toHaveAttribute("data-highlighted", "true"),
    );
    expect(window.location.search).toBe("");
    window.history.pushState({}, "", "/");
  });
});
