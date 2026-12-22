/**
 * @vitest-environment jsdom
 *
 * The chat's inline live browser card: while a bot's latest turn uses its
 * browser, the reply shows the site, a watch-only stream, and Open browser
 * and Take control. noVNC is faked; its canvas needs a real browser.
 */
import React from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { BrowserRouter } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { ChatPane } from "@/components/ChatPane";
import { useBotsStore } from "@/store/bots";
import { chatSessions } from "@/store/chats";
import type { ChatMessage } from "@/lib/chat-types";
import type { Bot } from "../../../apps/web/src/shared/api/bots";
import type { BrowserStatus, DriverBody, VncTicket } from "../../../apps/web/src/shared/api/live";
import type { CatalogModel } from "../../../apps/web/src/shared/api/models";
import { botStream } from "../fakes/sse";
import { AppQueryProvider } from "../query-provider";
import { chatBackend } from "./chat-backend";
import { signedInAs, viewerLoaded } from "../fakes/viewer";
import { novnc as fakes } from "../fakes/novnc";

vi.mock("@/lib/sse", async () => (await import("../fakes/sse")).sseModule);
vi.mock("@novnc/novnc", async () => (await import("../fakes/novnc")).novncModule);

const model = {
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
} as CatalogModel;

const HOST = {
  id: "host",
  conversationId: "c1",
  name: "Host Bot",
  modelId: "test-model",
  browserProfile: "shared",
  browserPlace: null,
  toolPermissions: {},
  guestIds: [],
} as unknown as Bot;

let api: ReturnType<typeof chatBackend>;
let browser: BrowserStatus;

const searching: ChatMessage = {
  id: "a0",
  role: "assistant",
  text: "",
  status: "done",
  createdAt: 1,
  toolCalls: [{ id: "t0", name: "tool_search", args: {}, status: "done" }],
};

const browsing: ChatMessage = {
  id: "a1",
  role: "assistant",
  text: "",
  status: "streaming",
  createdAt: 1,
  toolCalls: [
    {
      id: "t1",
      name: "browser_navigate",
      args: { url: "https://mcpbuilder.app/" },
      status: "done",
    },
  ],
};

beforeEach(() => {
  fakes.rfbs.length = 0;
  localStorage.clear();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  api = chatBackend(HOST);
  signedInAs(api, "owner");
  browser = {
    active: true,
    profile: "shared",
    url: "https://mcpbuilder.app/leaderboard",
    driver: "agent",
    mode: "vnc",
    scale: 1,
    takeover: null,
    place: null,
    starting: false,
    phase: null,
    error: null,
  };
  api.get("/bots/host/browser", () => browser);
  api.post<DriverBody>("/bots/host/browser/driver", (request) => {
    browser = { ...browser, driver: request.body.driver };
    return { driver: request.body.driver };
  });
  api.post("/bots/host/browser/vnc-ticket", (): VncTicket => ({
    path: "/api/v1/bots/host/browser/vnc?ticket=t1",
    scale: 1,
  }));
  api.post("/bots/host/browser/resize", (request) => request.body);
  useBotsStore.setState({
    bots: [{ ...HOST, unread: false, replying: false, approvals: 0, questions: 0 }],
    canAnswer: true,
    fullBots: {},
  } as never);
  chatSessions.store.setState({ sessions: {} });
});

async function renderPane(messages: ChatMessage[]) {
  render(
    <AppQueryProvider>
      <BrowserRouter>
        <ConfirmProvider>
          <ChatPane bot={HOST} models={[model]} canAnswer onEditBot={() => {}} />
        </ConfirmProvider>
      </BrowserRouter>
    </AppQueryProvider>,
  );
  await viewerLoaded(api);
  act(() => {
    botStream("host").send({ type: "snapshot", state: { messages, busy: true, queued: [] } });
  });
}

const user = userEvent.setup();

describe("inline live browser card", () => {
  it("shows the site going live with Open browser and Take control", async () => {
    await renderPane([searching, browsing]);
    const card = await screen.findByTestId("live-browser-card");
    expect(within(card).getByText("mcpbuilder.app")).toBeTruthy();
    await waitFor(() => expect(fakes.rfbs).toHaveLength(1));
    act(() => {
      fakes.rfbs[0]!.dispatchEvent(new Event("connect"));
    });
    expect(within(card).getByText("Live")).toBeTruthy();
    expect(within(card).getAllByRole("button", { name: "Open browser" })).toHaveLength(2);
    expect(within(card).getByRole("button", { name: "Take control" })).toBeTruthy();
    expect(api.sent("POST", "/bots/host/browser/resize")).toHaveLength(0);
  });

  it("keeps one card and one stream while the bot takes more browser steps", async () => {
    await renderPane([searching, browsing]);
    await screen.findByTestId("live-browser-card");
    await waitFor(() => expect(fakes.rfbs).toHaveLength(1));
    const clicking: ChatMessage = {
      id: "a2",
      role: "assistant",
      text: "Clicking Get started:",
      status: "streaming",
      createdAt: 2,
      toolCalls: [{ id: "t2", name: "browser_click", args: { ref: "f1" }, status: "running" }],
    };
    act(() => {
      botStream("host").send({
        type: "snapshot",
        state: {
          messages: [searching, { ...browsing, text: "Opened it.", status: "done" }, clicking],
          busy: true,
          queued: [],
        },
      });
    });
    await screen.findByText("Clicking Get started:");
    expect(screen.getAllByTestId("live-browser-card")).toHaveLength(1);
    expect(
      (fakes.rfbs[0] as unknown as { disconnect: () => void }).disconnect,
    ).not.toHaveBeenCalled();
    expect(fakes.rfbs).toHaveLength(1);
  });

  it("takes control and opens the browser panel docked for the owner to drive", async () => {
    localStorage.setItem("tiny-agents:live-view-layout", "pip");
    await renderPane([browsing]);
    const card = await screen.findByTestId("live-browser-card");
    await user.click(within(card).getByRole("button", { name: "Take control" }));
    await waitFor(() =>
      expect(
        api.sent<DriverBody>("POST", "/bots/host/browser/driver").map((r) => r.body.driver),
      ).toEqual(["human"]),
    );
    const panel = await screen.findByTestId("browser-panel");
    expect(panel.dataset.layout).toBe("docked");
    expect(screen.queryByTestId("live-browser-card")).toBeNull();
  });

  it("opens the browser panel from Open browser", async () => {
    await renderPane([browsing]);
    const card = await screen.findByTestId("live-browser-card");
    await user.click(within(card).getByText("Open browser"));
    expect(await screen.findByTestId("browser-panel")).toBeTruthy();
    expect(api.sent("POST", "/bots/host/browser/driver")).toHaveLength(0);
  });

  const asked: ChatMessage = {
    id: "u2",
    role: "user",
    text: "next",
    status: "done",
    createdAt: 2,
  };
  const snapshot = (messages: ChatMessage[], busy: boolean) =>
    act(() => {
      botStream("host").send({ type: "snapshot", state: { messages, busy, queued: [] } });
    });
  const disconnects = () =>
    (fakes.rfbs[0] as unknown as { disconnect: ReturnType<typeof vi.fn> }).disconnect;

  it("keeps the same stream when the owner writes again and the bot browses on", async () => {
    await renderPane([browsing]);
    await screen.findByTestId("live-browser-card");
    await waitFor(() => expect(fakes.rfbs).toHaveLength(1));

    snapshot([browsing, asked], false);
    await screen.findByText("next");
    snapshot([browsing, asked, { ...searching, id: "a3" }], true);
    snapshot(
      [browsing, asked, { ...searching, id: "a3" }, { ...browsing, id: "a4", text: "Again." }],
      true,
    );
    await screen.findByText("Again.");

    expect(screen.getAllByTestId("live-browser-card")).toHaveLength(1);
    expect(disconnects()).not.toHaveBeenCalled();
    expect(fakes.rfbs).toHaveLength(1);
  });

  it("leaves the card out once a turn ends without browsing, or the browser closes", async () => {
    const answered: ChatMessage = {
      id: "a5",
      role: "assistant",
      text: "Done.",
      status: "done",
      createdAt: 3,
    };
    await renderPane([browsing]);
    await screen.findByTestId("live-browser-card");
    snapshot([browsing, asked, answered], false);
    await screen.findByText("Done.");
    expect(screen.queryByTestId("live-browser-card")).toBeNull();

    browser = { ...browser, active: false, mode: null };
    const polled = api.sent("GET", "/bots/host/browser").length;
    snapshot([browsing], true);
    await waitFor(() =>
      expect(api.sent("GET", "/bots/host/browser").length).toBeGreaterThan(polled),
    );
    expect(screen.queryByTestId("live-browser-card")).toBeNull();
  });

  it("floats outside the scrolling message list and can be dismissed for the current turn", async () => {
    await renderPane([browsing]);
    const card = await screen.findByTestId("live-browser-card");
    expect(card.closest('[data-slot="message-scroller-content"]')).toBeNull();

    await user.click(within(card).getByRole("button", { name: "Hide browser preview" }));
    expect(screen.queryByTestId("live-browser-card")).toBeNull();

    snapshot([browsing, asked], false);
    snapshot([browsing, asked, { ...browsing, id: "a6", createdAt: 4 }], true);
    expect(await screen.findByTestId("live-browser-card")).toBeInTheDocument();
  });
});
