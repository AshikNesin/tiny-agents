/**
 * @vitest-environment jsdom
 *
 * Chat keys: the same single-letter commands as the Code workspace. The bot
 * stream is a fake (fakes/sse.ts) and the server is fakeApi(), so no server
 * is involved.
 */
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { Toaster } from "@groot/ui/sonner";
import { ChatPane } from "@/components/ChatPane";
import { ShortcutsDialog, useKeyCommands } from "@/components/keys";
import { useBotsStore } from "@/store/bots";
import { chatSessions } from "@/store/chats";
import type { Bot, SendMessageBody } from "../../../apps/web/src/shared/api/bots";
import type { CatalogModel } from "../../../apps/web/src/shared/api/models";
import { botStream } from "../fakes/sse";
import { AppQueryProvider } from "../query-provider";
import { chatBackend } from "./chat-backend";
import { signedInAs, viewerLoaded } from "../fakes/viewer";

let api: ReturnType<typeof chatBackend>;

vi.mock("@/lib/sse", async () => (await import("../fakes/sse")).sseModule);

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

const entry = (id: string, extra: Record<string, unknown> = {}) => ({
  ...HOST,
  id,
  conversationId: `c-${id}`,
  name: `Bot ${id}`,
  unread: false,
  replying: false,
  approvals: 0,
  questions: 0,
  pinnedAt: null,
  isDefault: false,
  lastActivityAt: "2026-11-01T00:00:00.000Z",
  ...extra,
});

function seedStore() {
  useBotsStore.setState({
    bots: [
      entry("host", { lastActivityAt: "2026-11-03T00:00:00.000Z" }),
      entry("asks", { questions: 1, lastActivityAt: "2026-10-20T00:00:00.000Z" }),
      entry("older", { lastActivityAt: "2026-11-01T00:00:00.000Z" }),
      entry("approves", {
        approvals: 1,
        lastActivityAt: "2026-10-15T00:00:00.000Z",
      }),
    ],
    canAnswer: true,
    fullBots: {},
  });
  chatSessions.store.setState({ sessions: {} });
}

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}

async function renderPane() {
  render(
    <AppQueryProvider>
      <MemoryRouter initialEntries={["/chats/host"]}>
        <Where />
        <Toaster />
        <ShortcutsDialog />
        <Routes>
          <Route
            path="/chats/:botId"
            element={<ChatPane bot={HOST} models={[model]} canAnswer onEditBot={() => {}} />}
          />
        </Routes>
      </MemoryRouter>
    </AppQueryProvider>,
  );
  await viewerLoaded(api);
  return screen.getByRole("textbox") as HTMLTextAreaElement;
}

const press = (key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    fireEvent.keyDown(document.body, { key, ...init });
  });
const sends = () => api.sent<SendMessageBody>("POST", "/bots/host/messages");
const where = () => screen.getByTestId("where").textContent;

beforeEach(() => {
  fireEvent.pointerDown(document.body);
  useKeyCommands.setState({ helpOpen: false });
  seedStore();
  api = chatBackend(HOST);
  signedInAs(api, "owner");
  api.post("/bots/host/rewind", () => HOST);
  localStorage.clear();
});

describe("chat keys", () => {
  it("? lists the chat's keys", async () => {
    await renderPane();
    press("?", { shiftKey: true });
    const keys = screen.getByTestId("code-keys");
    expect(keys).toHaveTextContent("Next bot");
    expect(keys).toHaveTextContent("Next bot that needs you");
    expect(keys).toHaveTextContent("Write to the bot");
    expect(keys).not.toHaveTextContent("Past chats");
    expect(keys).not.toHaveTextContent("New chat");
  });

  it("c puts the cursor in the composer, and a letter typed there is text", async () => {
    const composer = await renderPane();
    (document.activeElement as HTMLElement | null)?.blur();
    press("c");
    expect(document.activeElement).toBe(composer);
    fireEvent.keyDown(composer, { key: "j" });
    expect(where()).toBe("/chats/host");
  });

  it("j and k walk the bots in the sidebar's order; u jumps to the next one that needs you", async () => {
    const composer = await renderPane();
    composer.blur();
    press("k");
    expect(where()).toBe("/chats/host");
    press("j");
    expect(where()).toBe("/chats/older");
    press("u");
    expect(where()).toBe("/chats/asks");
  });

  it("n, h and the old new-chat chord leave the conversation alone", async () => {
    api.post("/bots/host/reset-context", () => ({ ...HOST, conversationId: "c2" }));
    const composer = await renderPane();
    composer.blur();
    press("n");
    press("h");
    press("o", { shiftKey: true, ctrlKey: true });
    press("o", { shiftKey: true, metaKey: true });
    await act(async () => {});
    expect(api.sent("POST", "/bots/host/reset-context")).toHaveLength(0);
    expect(screen.queryByText("Chat history")).toBeNull();
  });

  it("Escape leaves an idle composer, so the next letter is a key again", async () => {
    const composer = await renderPane();
    act(() => {
      botStream("host").send({
        type: "snapshot",
        state: { messages: [], busy: false, queued: [] },
      });
    });
    await waitFor(() => expect(composer).toHaveFocus());

    await userEvent.keyboard("{Escape}j");

    expect(composer).not.toHaveFocus();
    expect(composer.value).toBe("");
    expect(where()).toBe("/chats/older");
  });

  it("Escape in the composer stops a reply first, and leaves the box on the second press", async () => {
    const composer = await renderPane();
    act(() => {
      botStream("host").send({ type: "snapshot", state: { messages: [], busy: true, queued: [] } });
    });
    await waitFor(() => expect(composer).toHaveFocus());

    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(api.sent("POST", "/bots/host/abort")).toHaveLength(1));
    expect(composer).toHaveFocus();

    await userEvent.keyboard("{Escape}");
    expect(composer).not.toHaveFocus();
    expect(api.sent("POST", "/bots/host/abort")).toHaveLength(1);
  });

  it("Escape outside the composer stops a reply", async () => {
    const composer = await renderPane();
    act(() => {
      botStream("host").send({
        type: "snapshot",
        state: { messages: [], busy: true, queued: [] },
      });
    });
    composer.blur();
    press("Escape");
    await waitFor(() => expect(api.sent("POST", "/bots/host/abort")).toHaveLength(1));
  });
});

describe("the last turn", () => {
  const conversation = () =>
    act(() => {
      botStream("host").send({
        type: "snapshot",
        state: {
          messages: [
            {
              id: "e1",
              role: "user",
              text: "Find flights",
              status: "done",
              createdAt: 1,
            },
            {
              id: "e2",
              role: "assistant",
              text: "Echo: Find flights",
              status: "done",
              createdAt: 2,
            },
          ],
          busy: false,
          queued: [],
        },
      });
    });

  it("t runs it again from before it", async () => {
    const composer = await renderPane();
    conversation();
    composer.blur();
    press("t");

    await waitFor(() => expect(sends()).not.toHaveLength(0));
    expect(api.sent("POST", "/bots/host/rewind").map((request) => request.body)).toEqual([
      { at: "e1" },
    ]);
    expect(sends().at(-1)?.body.text).toBe("Find flights");
  });

  it("t says the earlier version went to past chats, and Open shows it", async () => {
    api.get("/bots/host/chats", () => ({
      chats: [
        {
          id: "pc1",
          title: "Find flights",
          startedAt: "2026-04-10T10:00:00.000Z",
          endedAt: "2026-04-10T11:00:00.000Z",
          lastMessagePreview: null,
          messageCount: 2,
        },
      ],
    }));
    const composer = await renderPane();
    conversation();
    composer.blur();
    press("t");

    await userEvent.click(await screen.findByRole("button", { name: "Open" }));
    expect(screen.getByText("Earlier version saved to past chats")).toBeInTheDocument();
    await waitFor(() => expect(where()).toBe("/chats/host/history/pc1"));
  });

  it("e puts it in the composer, and sending goes back to before it with the edit", async () => {
    const composer = await renderPane();
    conversation();
    composer.blur();
    press("e");

    expect(composer.value).toBe("Find flights");
    expect(screen.getByText(/Editing your last message/)).toBeInTheDocument();
    fireEvent.change(composer, {
      target: { value: "Find flights in December" },
    });
    fireEvent.keyDown(composer, { key: "Enter" });

    await waitFor(() => expect(sends()).not.toHaveLength(0));
    expect(api.sent("POST", "/bots/host/rewind").map((request) => request.body)).toEqual([
      { at: "e1" },
    ]);
    expect(sends().at(-1)?.body.text).toBe("Find flights in December");
    expect(screen.queryByText(/Editing your last message/)).not.toBeInTheDocument();
  });

  it("offers Edit and Retry on the last message itself", async () => {
    await renderPane();
    conversation();
    expect(screen.getByRole("button", { name: "Edit this message" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run this again" })).toBeInTheDocument();
  });
});

describe("approvals by key", () => {
  const waiting = (...taskIds: number[]) =>
    act(() => {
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
              toolCalls: taskIds.map((taskId) => ({
                id: `c${taskId}`,
                name: "pay_invoice",
                args: { amount: 120 + taskId },
                status: "awaiting_approval",
                taskId,
              })),
            },
          ],
          busy: true,
          queued: [],
        },
      });
    });
  const decisions = (taskId: number) =>
    api
      .sent<{ decision: string }>("POST", `/bots/host/approvals/${taskId}`)
      .map((request) => request.body.decision);

  beforeEach(() => {
    api.post("/bots/host/approvals/:taskId", () => ({ decided: "approved" }));
  });

  it("a approves the oldest approval that waits, and its Approve button shows the key", async () => {
    const composer = await renderPane();
    waiting(3, 4);
    await userEvent.type(composer, "a");
    expect(composer.value).toBe("a");
    expect(decisions(3)).toEqual([]);
    composer.blur();
    const approve = screen.getAllByRole("button", { name: "Approve" });
    expect(approve[0]).toHaveAttribute("title", "Approve (a)");
    expect(approve[1]).not.toHaveAttribute("title");

    await userEvent.keyboard("a");

    await waitFor(() => expect(decisions(3)).toEqual(["approved"]));
    expect(decisions(4)).toEqual([]);
  });

  it("leaves the composer alone when the chat opens on an approval, so a answers it at once", async () => {
    const composer = await renderPane();
    waiting(3);
    await screen.findByRole("button", { name: "Approve" });
    expect(composer).not.toHaveFocus();

    await userEvent.keyboard("a");

    await waitFor(() => expect(decisions(3)).toEqual(["approved"]));
    expect(composer.value).toBe("");
  });

  it("d denies it", async () => {
    const composer = await renderPane();
    waiting(5);
    composer.blur();

    await userEvent.keyboard("d");

    await waitFor(() => expect(decisions(5)).toEqual(["denied"]));
  });

  it("? lists approve and deny while one waits", async () => {
    const composer = await renderPane();
    waiting(7);
    composer.blur();
    press("?", { shiftKey: true });
    const keys = screen.getByTestId("code-keys");
    expect(keys).toHaveTextContent("Approve what the bot asks");
    expect(keys).toHaveTextContent("Deny what the bot asks");
  });
});

describe("reset context by key", () => {
  it("Shift+R starts the bot on a fresh context", async () => {
    api.post("/bots/host/reset-context", () => ({ ...HOST, conversationId: "c2" }));
    const composer = await renderPane();
    act(() => {
      botStream("host").send({
        type: "snapshot",
        state: {
          messages: [
            { id: "e1", role: "user", text: "Hi", status: "done", createdAt: 1 },
            { id: "e2", role: "assistant", text: "Hello", status: "done", createdAt: 2 },
          ],
          busy: false,
          queued: [],
        },
      });
    });
    composer.blur();

    await userEvent.keyboard("{Shift>}R{/Shift}");

    await waitFor(() => expect(api.sent("POST", "/bots/host/reset-context")).toHaveLength(1));
  });
});
