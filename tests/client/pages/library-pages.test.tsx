/**
 * @vitest-environment jsdom
 *
 * The library pages (skills, connections, vault) use the app's shared pieces:
 * link rows, the shared confirm dialog, the shared "Used by bots" section and
 * an error state with Retry.
 */
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { MemoryRouter, RouterProvider, createMemoryRouter } from "react-router-dom";
import { GrootUIProvider } from "@groot/ui";
import { SkillsPage } from "../../../apps/web/src/core-plugins/skills/web/Skills";
import { SkillDetail } from "../../../apps/web/src/core-plugins/skills/web/SkillDetail";
import { ConnectionDetail } from "../../../apps/web/src/core-plugins/connections/web/ConnectionDetail";
import { VaultItemDetail } from "../../../apps/web/src/core-plugins/vault/web/VaultItemDetail";
import { VaultList } from "../../../apps/web/src/core-plugins/vault/web/VaultList";
import { StepUpProvider } from "@/components/vault/StepUp";
import { vaultApi } from "@/lib/vault-api";
import { StagedAttachment } from "@/components/Attachments";
import { useBotsStore } from "@/store/bots";
import type { BotListEntry } from "../../../apps/web/src/shared/api/bots";
import type { Skill } from "../../../apps/web/src/core-plugins/skills/contract";
import type { Connection } from "../../../apps/web/src/core-plugins/connections/contract";
import type { VaultItem, VaultOverview } from "../../../apps/web/src/shared/api/vault";
import { FIXED_NOW } from "../../test-clock";
import { ApiFailure, fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

vi.mock("@/lib/sse", async () => (await import("../fakes/sse")).sseModule);

let api: ReturnType<typeof fakeApi>;

const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
const user = userEvent.setup();
const bot = (id: string, name: string): BotListEntry => ({
  id,
  conversationId: `c-${id}`,
  name,
  description: "",
  modelId: null,
  lastMessagePreview: null,
  lastActivityAt: FIXED_NOW,
  lastReadAt: null,
  unread: false,
  replying: false,
  approvals: 0,
  questions: 0,
  pinnedAt: null,
  isDefault: false,
});
const BOTS = [bot("b1", "Helper Bot"), bot("b2", "Journal Bot")];

const skill: Skill = {
  id: "s1",
  name: "deploy",
  description: "Deploy the app",
  body: "Run it.",
  files: [],
  source: "manual",
  sourceUrl: null,
  allBots: false,
  botIds: ["b1"],
  revision: 1,
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
};

const connection: Connection = {
  id: "c1",
  name: "Notion",
  slug: "notion",
  url: "https://mcp.notion.example",
  transport: "streamable-http",
  authType: "none",
  headerName: null,
  hasSecret: false,
  secretRef: null,
  tools: [],
  allBots: false,
  botIds: ["b1", "b2"],
  status: "connected",
  createdAt: "2026-10-01T00:00:00.000Z",
};

beforeEach(() => {
  vaultApi.forgetStepUp();
  api = fakeApi();
  api.get("/bots", () => BOTS);
});

function renderSkillDetail() {
  api.get("/skills", (): Skill[] => [skill]);
  api.get("/skills/:id", () => skill);
  const router = createMemoryRouter(
    [
      { path: "/skills/:id", element: <SkillDetail id="s1" /> },
      { path: "/skills", element: <p>skills list</p> },
    ],
    { initialEntries: ["/skills/s1"] },
  );
  render(
    <AppQueryProvider>
      <GrootUIProvider>
        <RouterProvider router={router} />
      </GrootUIProvider>
    </AppQueryProvider>,
  );
}

function renderConnectionDetail(shown: Connection = connection) {
  useBotsStore.setState({ bots: BOTS, loading: false });
  api.get("/connections/:id", () => shown);
  render(
    <AppQueryProvider>
      <MemoryRouter>
        <GrootUIProvider>
          <StepUpProvider>
            <ConnectionDetail id="c1" />
          </StepUpProvider>
        </GrootUIProvider>
      </MemoryRouter>
    </AppQueryProvider>,
  );
}

describe("skills list", () => {
  it("lists each skill as a link to its page, so it can open in a new tab", async () => {
    api.get("/skills", () => [skill]);
    render(
      <AppQueryProvider>
        <MemoryRouter>
          <GrootUIProvider>
            <SkillsPage />
          </GrootUIProvider>
        </MemoryRouter>
      </AppQueryProvider>,
    );
    const row = await screen.findByRole("link", { name: /deploy/ });
    expect(row.getAttribute("href")).toBe("/skills/s1");
  });
});

describe("skill page", () => {
  it("asks in the shared confirm dialog before deleting, and Cancel keeps the skill", async () => {
    api.delete("/skills/:id", () => ({ deleted: true }));
    renderSkillDetail();
    await user.click(await screen.findByRole("button", { name: "Delete skill" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Delete skill?")).toBeTruthy();
    expect(
      within(dialog).getByText(`1 bot uses "deploy" and will lose access. This can't be undone.`),
    ).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await settle();
    expect(api.sent("DELETE", "/skills/s1")).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Delete skill" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }),
    );
    await settle();
    expect(api.sent("DELETE", "/skills/s1")).toHaveLength(1);
    expect(await screen.findByText("skills list")).toBeTruthy();
  });

  it("lists the bots as rows like a connection does, counting the bots that use it", async () => {
    renderSkillDetail();
    await screen.findByLabelText("Use deploy with Helper Bot");
    expect(screen.getByText("1 bot")).toBeTruthy();
    const rows = screen
      .getAllByRole("listitem")
      .filter((row) => (row.textContent ?? "").endsWith("Bot"));
    expect(rows.map((row) => row.textContent)).toEqual(["Helper Bot", "Journal Bot"]);
  });
});

describe("connection page", () => {
  it("asks in the shared confirm dialog, not for a password, before removing the connection", async () => {
    api.delete("/connections/:id", () => ({ deleted: true }));
    renderConnectionDetail();
    await user.click(await screen.findByRole("button", { name: "Remove connection" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("Remove connection?")).toBeTruthy();
    expect(
      within(dialog).getByText(
        `2 bots will lose these tools. "Notion" will be permanently removed.`,
      ),
    ).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    await settle();
    expect(screen.queryByLabelText("Password")).toBeNull();
    expect(api.sent("DELETE", "/connections/c1")).toHaveLength(1);
  });

  it("waits for Reconnect and says what came of it", async () => {
    const tool = { serverName: "x", label: "X", description: "", readOnly: true, enabled: true };
    api.post("/connections/:id/reconnect", () => ({ ...connection, status: "connected" }));
    renderConnectionDetail({
      ...connection,
      tools: [
        { ...tool, name: "a" },
        { ...tool, name: "b" },
      ],
    });
    await user.click(await screen.findByRole("button", { name: "Reconnect" }));
    expect(await screen.findByText("Connected · 2 tools")).toBeTruthy();
    expect(screen.queryByText("Reconnect started")).toBeNull();
  });

  it("fixes an unreachable address in place with Edit", async () => {
    const broken = {
      ...connection,
      url: "http://localhost:1/mcp",
      status: "error" as const,
      error: "fetch failed: bad port",
    };
    api.post("/vault/step-up", () => ({ token: "step-up-1", expiresAt: Date.now() + 300_000 }));
    api.patch("/connections/:id", (request) => ({ ...broken, ...(request.body as object) }));
    renderConnectionDetail(broken);
    expect(await screen.findByText("Can't reach localhost:1. Check the address")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Notion" });
    const address = within(dialog).getByLabelText("URL");
    await user.clear(address);
    await user.type(address, "https://mcp.notion.example/mcp");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await user.type(await screen.findByLabelText("Password"), "hunter2");
    await user.click(screen.getByRole("button", { name: "Confirm" }));
    await settle();
    expect(api.sent("PATCH", "/connections/c1").map((request) => request.body)).toEqual([
      { url: "https://mcp.notion.example/mcp" },
    ]);
  });

  it("shows the bots using it under one shared section", async () => {
    renderConnectionDetail();
    await screen.findByLabelText("Use Notion tools in Journal Bot");
    expect(screen.getByText("2 bots")).toBeTruthy();
  });
});

describe("vault item page", () => {
  it("offers Retry when the item fails to load", async () => {
    api.get("/vault/items/:handle", () => {
      throw new ApiFailure(500, "vault offline");
    });
    render(
      <AppQueryProvider>
        <MemoryRouter>
          <GrootUIProvider>
            <StepUpProvider>
              <VaultItemDetail handle="github" />
            </StepUpProvider>
          </GrootUIProvider>
        </MemoryRouter>
      </AppQueryProvider>,
    );
    expect(await screen.findByText("Couldn't load the item")).toBeTruthy();
    expect(screen.getByText("vault offline")).toBeTruthy();
    const before = api.sent("GET", "/vault/items/github").length;

    await user.click(screen.getByRole("button", { name: "Retry" }));
    await settle();
    expect(api.sent("GET", "/vault/items/github").length).toBe(before + 1);
  });
});

describe("vault list", () => {
  it("links the Settings → Models hint on keys the app uses", async () => {
    const appKey: VaultItem = {
      id: "v1",
      handle: "anthropic-key",
      kind: "api_key",
      backend: "local",
      audience: "app",
      label: "Anthropic",
      username: null,
      origins: [],
      hosts: [],
      inject: null,
      tools: [],
      effectiveTools: [],
      bots: null,
      approval: "allowed",
      effectiveApproval: "allowed",
      allowUnattended: false,
      whenToUse: null,
      card: null,
      hasTotp: false,
      disabled: false,
      field: null,
      lastUsedAt: null,
      lastUsedBy: null,
      createdAt: FIXED_NOW,
      updatedAt: FIXED_NOW,
    };
    api.get("/vault", (): VaultOverview => ({
      backends: [],
      primaryBackend: "local",
      items: [appKey],
      unlinked: [],
      kindDefaults: { login: [], card: [], identity: [], api_key: [] },
      movableToOnePassword: 0,
    }));
    render(
      <AppQueryProvider>
        <MemoryRouter>
          <GrootUIProvider>
            <StepUpProvider>
              <VaultList />
            </StepUpProvider>
          </GrootUIProvider>
        </MemoryRouter>
      </AppQueryProvider>,
    );

    expect(await screen.findByRole("link", { name: "Settings → Models" })).toHaveAttribute(
      "href",
      "/settings/models",
    );
  });
});

describe("staged attachment", () => {
  it("announces an upload in progress with the shared spinner", () => {
    render(
      <AppQueryProvider>
        <StagedAttachment
          attachment={{ key: "k1", name: "notes.pdf", status: "uploading" }}
          onRemove={() => {}}
        />
      </AppQueryProvider>,
    );
    expect(screen.getByRole("status", { name: "Uploading notes.pdf" })).toBeTruthy();
  });
});
