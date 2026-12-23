/**
 * @vitest-environment jsdom
 *
 * `ChatPane` opens an artifact beside the transcript and keeps it in the URL
 * (`?artifact=<id>&v=<seq>`), so a reload reopens it and closing it goes back.
 * The bot stream is a fake (fakes/sse.ts), markdown is a stand-in, and the
 * server is fakeApi().
 */
import React from "react";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, useLocation } from "react-router-dom";
import { ConfirmProvider } from "@groot/ui/primitives";
import { ChatPane } from "@/components/ChatPane";
import { useArtifactPanel } from "../../../apps/web/src/core-plugins/artifacts/web/store";
import { useBotsStore } from "@/store/bots";
import { chatSessions } from "@/store/chats";
import type {
  ArtifactDetail,
  ArtifactVersion,
} from "../../../apps/web/src/core-plugins/artifacts/contract";
import type { Bot } from "../../../apps/web/src/shared/api/bots";
import type { CatalogModel } from "../../../apps/web/src/shared/api/models";
import type { ChatMessage } from "@/lib/chat-types";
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

const NOW = "2026-10-01T00:00:00.000Z";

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
  name: "Researcher",
  description: "",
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
  autonomy: "prepare",
  yoloByDefault: false,
  browserProfile: "shared",
  browserPlace: null,
  pinnedAt: null,
  isDefault: false,
  guestIds: [],
  chatStartedAt: NOW,
  memoryCapturedThrough: null,
  connectionCapabilities: [],
  createdAt: NOW,
  updatedAt: NOW,
};

const DETAIL: ArtifactDetail = {
  id: "art1",
  botId: "host",
  slug: "vector-db",
  title: "Vector DB comparison",
  name: "vector-db.md",
  kind: "markdown",
  language: null,
  headSeq: 1,
  createdAt: NOW,
  updatedAt: NOW,
  versions: [
    { seq: 1, op: "create", title: "Vector DB comparison", author: "bot", createdAt: NOW },
  ],
};

const T = Date.now() - 10 * 60_000;
const MESSAGES: ChatMessage[] = [
  { id: "u1", role: "user", text: "Compare pgvector and Qdrant", status: "done", createdAt: T },
  {
    id: "a1",
    role: "assistant",
    text: "Saved it as a doc.",
    status: "done",
    createdAt: T,
    toolCalls: [
      {
        id: "c1",
        name: "create_artifact",
        args: {},
        status: "done",
        artifact: {
          id: "art1",
          slug: "vector-db",
          title: "Vector DB comparison",
          kind: "markdown",
          seq: 1,
        },
      },
    ],
  },
];

function Where() {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{`${pathname}${search}`}</output>;
}

let api: ReturnType<typeof chatBackend>;

async function mount(path: string) {
  render(
    <AppQueryProvider>
      <ConfirmProvider>
        <MemoryRouter initialEntries={["/tasks", path]} initialIndex={1}>
          <ChatPane bot={HOST} models={[model]} canAnswer onEditBot={() => {}} />
          <Where />
        </MemoryRouter>
      </ConfirmProvider>
    </AppQueryProvider>,
  );
  await viewerLoaded(api);
  botStream("host").send({
    type: "snapshot",
    state: { messages: MESSAGES, busy: false, queued: [] },
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
}

beforeEach(() => {
  api = chatBackend(HOST);
  signedInAs(api, "owner");
  api.get("/bots/:id/artifacts/:artifactId", () => DETAIL);
  api.get("/bots/:id/artifacts/:artifactId/versions/:seq", (): ArtifactVersion => ({
    seq: 1,
    op: "create",
    title: "Vector DB comparison",
    content: "pgvector wins for now",
    createdAt: NOW,
  }));
  useBotsStore.setState({
    bots: [{ ...HOST, unread: false, replying: false, approvals: 0, questions: 0 }],
    canAnswer: true,
    fullBots: {},
  });
  chatSessions.store.setState({ sessions: {} });
  localStorage.clear();
});

afterEach(() => useArtifactPanel.setState({ open: null }));

describe("an artifact opened from a bot's chat", () => {
  it("opens beside the transcript, names itself in the URL, and closes back", async () => {
    const user = userEvent.setup();
    await mount("/chats/host");

    await user.click(
      within(screen.getByTestId("artifact-card")).getByRole("button", { name: /open/i }),
    );

    const panel = await screen.findByTestId("artifact-panel");
    expect(within(panel).getByRole("heading", { name: "Vector DB comparison" })).toBeTruthy();
    expect(await within(panel).findByText("pgvector wins for now")).toBeTruthy();
    expect(screen.getByText("Saved it as a doc.")).toBeTruthy();
    expect(screen.getByTestId("where").textContent).toBe("/chats/host?artifact=art1&v=1");

    await user.click(within(panel).getByRole("button", { name: "Close artifact" }));

    expect(screen.queryByTestId("artifact-panel")).toBeNull();
    expect(screen.getByTestId("where").textContent).toBe("/chats/host");
  });

  it("reopens the artifact a reloaded link names", async () => {
    await mount("/chats/host?artifact=art1&v=1");

    const panel = await screen.findByTestId("artifact-panel");
    expect(await within(panel).findByText("pgvector wins for now")).toBeTruthy();
    expect(screen.getByText("Saved it as a doc.")).toBeTruthy();
  });
});
