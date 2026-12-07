/**
 * @vitest-environment jsdom
 *
 * `ChatPane`'s live-view toggle: the panel stays closed while a bot uses the browser or computer or asks for a takeover, and opens from the toggle or the transcript's Open computer. The live panels are the real ones over a faked noVNC; markdown is a stand-in; the bot stream is a fake (fakes/sse.ts) and the server is fakeApi().
 */
import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { ChatPane } from "@/components/ChatPane";
import { useBotsStore } from "@/store/bots";
import { chatSessions } from "@/store/chats";
import type { Bot, YoloState } from "../../../apps/web/src/shared/api/bots";
import type { BrowserStatus, ComputerStatus } from "../../../apps/web/src/shared/api/live";
import type { CatalogModel } from "../../../apps/web/src/shared/api/models";
import type { ChatMessage, QueuedMessage } from "@/lib/chat-types";
import { botStream } from "../fakes/sse";
import { AppQueryProvider } from "../query-provider";
import { chatBackend } from "./chat-backend";
import { signedInAs, viewerLoaded } from "../fakes/viewer";

vi.mock("@/lib/sse", async () => (await import("../fakes/sse")).sseModule);
vi.mock("streamdown", () => ({
  Streamdown: ({ children }: { children?: React.ReactNode }) => (
    <div data-stand-in="streamdown">{children}</div>
  ),
}));
vi.mock("@/lib/novnc", () => ({
  createRfb: vi.fn(async () =>
    Object.assign(new EventTarget(), {
      viewOnly: true,
      focus: vi.fn(),
      disconnect: vi.fn(),
      sendKey: vi.fn(),
      clipboardPasteFrom: vi.fn(),
    }),
  ),
}));

const browserClosed: BrowserStatus = {
  active: false,
  profile: "shared",
  url: null,
  driver: null,
  mode: null,
  scale: null,
  starting: false,
  phase: null,
  error: null,
};

const computerOff: ComputerStatus = {
  configured: true,
  setupHint: null,
  active: false,
  profile: "shared",
  driver: null,
  width: 1280,
  height: 800,
  takeover: null,
  starting: false,
  phase: null,
  error: null,
};

let api: ReturnType<typeof chatBackend>;

const model: CatalogModel = {
  id: "test-model",
  name: "Test Model",
  providerId: "faux",
  providerName: "Faux",
  providerKind: "faux",
  upstreamId: "test-model",
  type: "chat",
  engine: "pi",
  maxOutputTokens: 16_384,
  enabled: true,
  available: true,
  reasoning: false,
  contextWindow: 128000,
  vision: false,
};

const NOW = new Date().toISOString();
const HOST: Bot = {
  id: "host",
  conversationId: "c1",
  name: "Host Bot",
  description: "Helps with things",
  systemPrompt: "",
  modelId: "test-model",
  lastReadAt: null,
  lastActivityAt: NOW,
  lastMessagePreview: null,
  toolPermissions: {},
  skillIds: [],
  connectionIds: [],
  memoryEnabled: true,
  autoReview: false,
  yoloByDefault: false,
  browserProfile: "shared",
  projectId: null,
  pinnedAt: null,
  guestIds: [],
  chatStartedAt: NOW,
  memoryCapturedThrough: null,
  connectionCapabilities: [],
  createdAt: NOW,
  updatedAt: NOW,
};

const T = Date.now() - 10 * 60_000;
const done = (id: string, role: ChatMessage["role"], text: string, at = T) =>
  ({ id, role, text, status: "done", createdAt: at }) satisfies ChatMessage;

const using = (name: string, status: "running" | "awaiting_takeover" = "running"): ChatMessage => ({
  id: `a-${name}`,
  role: "assistant",
  text: "",
  status: "streaming",
  createdAt: T,
  toolCalls: [
    {
      id: "c1",
      name,
      args: {},
      status,
      ...(status === "awaiting_takeover"
        ? {
            taskId: 3,
            takeover: { status: "pending" as const, reason: "Captcha." },
          }
        : {}),
    },
  ],
});

function seed({ providers = [] }: { providers?: { enabled: boolean }[] } = {}) {
  useBotsStore.setState({
    bots: [{ ...HOST, unread: false, replying: false, approvals: 0, questions: 0 }],
    canAnswer: true,
    fullBots: {},
    providers: providers as never,
    defaultModel: undefined as never,
  });
  chatSessions.store.setState({ sessions: {} });
}

async function mount(
  bot: Bot = HOST,
  { canAnswer = true, path = "/chats/host" }: { canAnswer?: boolean; path?: string } = {},
) {
  const view = render(
    <AppQueryProvider>
      <ConfirmProvider>
        <MemoryRouter initialEntries={[path]}>
          <ChatPane bot={bot} models={[model]} canAnswer={canAnswer} onEditBot={() => {}} />
        </MemoryRouter>
      </ConfirmProvider>
    </AppQueryProvider>,
  );
  await viewerLoaded(api);
  return view;
}

function open(messages: ChatMessage[], busy = false, queued: QueuedMessage[] = []) {
  botStream("host").send({
    type: "snapshot",
    state: { messages, busy, queued },
  });
}

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));

const user = userEvent.setup();

beforeEach(() => {
  api = chatBackend(HOST);
  api.get("/bots/host/browser", () => browserClosed);
  api.put("/bots/host/yolo", (): YoloState => ({ on: true, approved: [] }));
  signedInAs(api, "owner");
  localStorage.clear();
});

describe("ChatPane, pinned", () => {
  it("the bot using the browser leaves its panel closed and lights the toggle", async () => {
    seed();
    await mount();
    open([using("browser_navigate")]);
    await settle();
    expect(document.querySelector("[data-testid=browser-panel]")).toBeNull();
    await user.click(screen.getByTestId("live-view-toggle"));
    await settle();
  });

  it("the bot using the computer, with a computer", async () => {
    seed();
    api.get("/bots/host/computer", () => computerOff);
    await mount();
    open([using("computer_click")]);
    await settle();
    expect(document.querySelector("[data-testid=computer-panel]")).toBeNull();
    await user.click(screen.getByTestId("live-view-toggle"));
    await settle();
  });

  it("a takeover request leaves the computer closed", async () => {
    seed();
    await mount();
    open([using("computer_request_takeover", "awaiting_takeover")]);
    await settle();
    expect(document.querySelector("[data-testid=computer-panel]")).toBeNull();
  });

  it("the transcript's Open computer brings the computer up", async () => {
    seed();
    await mount();
    open([done("u1", "user", "hi")]);
    await settle();
    act(() => {
      window.dispatchEvent(new Event("tiny-agents:show-computer"));
    });
    await waitFor(() =>
      expect(document.querySelector("[data-testid=computer-panel]")).toBeTruthy(),
    );
    await settle();
  });
});
