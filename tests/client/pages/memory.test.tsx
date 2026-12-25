import React from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, beforeEach, expect, it } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import { MemoryPage } from "../../../apps/web/src/core-plugins/memory/web/Memory";
import { GrootUIProvider } from "@groot/ui/provider";
import type { Bot, BotListEntry } from "../../../apps/web/src/shared/api/bots";
import type { Deleted } from "../../../apps/web/src/shared/api/common";
import type {
  MemoryPageRecord,
  MemoryPageRevisionsResponse,
  MemoryPageSaveResult,
  MemoryPagesResponse,
} from "../../../apps/web/src/core-plugins/memory/contract";
import { FIXED_NOW } from "../../test-clock";
import { fakeApi } from "../fakes/api";
import { AppQueryProvider } from "../query-provider";

let api: ReturnType<typeof fakeApi>;

const LIMITS = {
  userMd: 1_800,
  memoryMd: 3_200,
  topicMd: 12_000,
  topicIndex: 1_200,
  summaryMax: 140,
};

function page(partial: Partial<MemoryPageRecord> & { id: string; path: string }): MemoryPageRecord {
  const content = partial.content ?? "- Prefers TypeScript";
  return {
    scope: partial.path === "USER.md" || partial.path.startsWith("shared/") ? "owner" : "bot",
    botId: null,
    summary: "",
    content,
    revision: 1,
    lastSource: "capture",
    charCount: content.length,
    charLimit: partial.path === "USER.md" ? LIMITS.userMd : LIMITS.memoryMd,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    ...partial,
  };
}

function bot(id: string, name: string): Bot {
  return {
    id,
    name,
    description: "",
    systemPrompt: "",
    modelId: null,
    conversationId: `c-${id}`,
    chatStartedAt: FIXED_NOW,
    lastReadAt: null,
    lastActivityAt: FIXED_NOW,
    lastMessagePreview: null,
    memoryEnabled: true,
    autoReview: false,
    autonomy: "prepare",
    yoloByDefault: false,
    memoryCapturedThrough: null,
    pinnedAt: null,
    isDefault: false,
    browserProfile: "shared",
    browserPlace: null,
    createdAt: FIXED_NOW,
    updatedAt: FIXED_NOW,
    toolPermissions: {},
    skillIds: [],
    connectionIds: [],
    connectionCapabilities: [],
    guestIds: [],
  };
}

function listed(id: string, name: string): BotListEntry {
  return {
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
  };
}

function renderPage() {
  return render(
    <AppQueryProvider>
      <GrootUIProvider>
        <MemoryRouter>
          <MemoryPage />
        </MemoryRouter>
      </GrootUIProvider>
    </AppQueryProvider>,
  );
}

describe("MemoryPage", () => {
  beforeEach(() => {
    api = fakeApi();
  });

  it("renders shared USER.md, per-bot MEMORY.md, and topics, and saves edits inline", async () => {
    const userMd = page({ id: "p-user", path: "USER.md", content: "- Lives in Chennai" });
    const botMd = page({
      id: "p-b1",
      scope: "bot",
      botId: "b1",
      path: "MEMORY.md",
      content: "- Uses pnpm",
    });
    const topic = page({
      id: "p-t1",
      scope: "bot",
      botId: "b1",
      path: "topics/deploy.md",
      summary: "Fly deploy notes",
      content: "- Staging on port 4100",
      charLimit: LIMITS.topicMd,
    });

    const state: MemoryPagesResponse = {
      ownerPages: [userMd],
      botPages: { b1: [botMd, topic] },
      limits: LIMITS,
    };

    api.get("/bots", () => [listed("b1", "Helper Bot")]);
    api.get("/bots/b1", () => bot("b1", "Helper Bot"));
    api.get("/memory/pages", () => state);
    api.put("/memory/pages", (req): MemoryPageSaveResult => {
      const body = req.body as { path: string; content: string };
      const updated = page({ ...userMd, content: body.content, revision: 2, lastSource: "user" });
      state.ownerPages = [updated];
      return { page: updated, redacted: false };
    });

    const user = userEvent.setup();
    renderPage();

    const sharedRow = await screen.findByRole("button", { name: /^About you/ });
    expect(sharedRow).toHaveTextContent("18 / 1,800");
    expect(screen.getByRole("heading", { name: "Shared" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Helper Bot" })).toBeInTheDocument();
    expect(screen.getByText("topics/deploy.md")).toBeInTheDocument();
    expect(screen.getByText("1 topic")).toBeInTheDocument();
    expect(screen.queryByDisplayValue("- Lives in Chennai")).not.toBeInTheDocument();

    await user.click(sharedRow);
    await user.click(screen.getByRole("button", { name: /^What Helper Bot remembers/ }));
    expect(screen.getByDisplayValue("- Lives in Chennai")).toBeInTheDocument();
    expect(screen.getByDisplayValue("- Uses pnpm")).toBeInTheDocument();

    const userBox = screen.getByLabelText("USER.md");
    await user.clear(userBox);
    await user.type(userBox, "- Lives in Bengaluru");
    await user.click(within(sharedRow.closest("li")!).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(screen.getByDisplayValue("- Lives in Bengaluru")).toBeInTheDocument(),
    );
  });

  it("opens revision history and supports 1-click undo", async () => {
    const userMd = page({ id: "p-user", path: "USER.md", content: "- New note", revision: 2 });
    const state: MemoryPagesResponse = {
      ownerPages: [userMd],
      botPages: {},
      limits: LIMITS,
    };

    api.get("/bots", () => []);
    api.get("/memory/pages", () => state);
    api.get("/memory/pages/p-user/revisions", (): MemoryPageRevisionsResponse => ({
      revisions: [
        {
          id: "rev-2",
          pageId: "p-user",
          revision: 2,
          source: "capture",
          reason: "Auto-learned from chat",
          previousContent: "- Old note",
          content: "- New note",
          previousSummary: "",
          summary: "",
          createdAt: FIXED_NOW,
        },
      ],
    }));
    api.post("/memory/pages/p-user/undo", (): MemoryPageSaveResult => {
      const reverted = page({ ...userMd, content: "- Old note", revision: 3, lastSource: "undo" });
      state.ownerPages = [reverted];
      return { page: reverted, redacted: false };
    });

    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: /^About you/ }));
    expect(screen.getByDisplayValue("- New note")).toBeInTheDocument();
    await user.click(screen.getByLabelText("History for USER.md"));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Auto-learned from chat")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Undo latest change" }));

    await waitFor(() => expect(screen.getByDisplayValue("- Old note")).toBeInTheDocument());
  });

  it("filters pages by search query, deletes a topic at once, and undoes it from the toast", async () => {
    const topic = page({
      id: "p-t1",
      scope: "bot",
      botId: "b1",
      path: "topics/deploy.md",
      summary: "Fly deploy notes",
      content: "- Staging on port 4100",
      charLimit: LIMITS.topicMd,
    });
    const state: MemoryPagesResponse = {
      ownerPages: [],
      botPages: { b1: [topic] },
      limits: LIMITS,
    };

    api.get("/bots", () => [listed("b1", "Helper Bot")]);
    api.get("/bots/b1", () => bot("b1", "Helper Bot"));
    api.get("/memory/pages", () => state);
    api.delete("/memory/pages/p-t1", (): Deleted => {
      state.botPages.b1 = [];
      return { deleted: true };
    });
    const undone: string[] = [];
    api.post("/memory/pages/p-t1/undo", (): MemoryPageSaveResult => {
      undone.push("p-t1");
      state.botPages.b1 = [topic];
      return { page: topic, redacted: false };
    });

    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText("topics/deploy.md")).toBeInTheDocument());
    await user.type(screen.getByLabelText("Search memories"), "nomatch");
    expect(screen.getByText("No matching memory pages")).toBeInTheDocument();

    await user.clear(screen.getByLabelText("Search memories"));
    await user.click(screen.getByLabelText("Delete topics/deploy.md"));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(await screen.findByText("Deleted topics/deploy.md")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByLabelText("Delete topics/deploy.md")).not.toBeInTheDocument(),
    );

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(undone).toEqual(["p-t1"]);
    expect(await screen.findByLabelText("Delete topics/deploy.md")).toBeInTheDocument();
  });

  it("focuses an opened page, saves it with Cmd+Enter and cancels with Escape", async () => {
    const userMd = page({ id: "p-user", path: "USER.md", content: "- Lives in Chennai" });
    const state: MemoryPagesResponse = { ownerPages: [userMd], botPages: {}, limits: LIMITS };
    api.get("/bots", () => []);
    api.get("/memory/pages", () => state);
    api.put("/memory/pages", (req): MemoryPageSaveResult => {
      const body = req.body as { content: string };
      const updated = page({ ...userMd, content: body.content, revision: 2, lastSource: "user" });
      state.ownerPages = [updated];
      return { page: updated, redacted: false };
    });
    const user = userEvent.setup();
    renderPage();

    const row = await screen.findByRole("button", { name: /^About you/ });
    await user.click(row);
    const box = screen.getByLabelText("USER.md");
    expect(box).toHaveFocus();
    await user.keyboard("{Control>}{End}{/Control}{Enter}- Drinks tea");
    await user.keyboard("{Meta>}{Enter}{/Meta}");
    await waitFor(() =>
      expect(api.sent("PUT", "/memory/pages").map((request) => request.body)).toEqual([
        expect.objectContaining({ path: "USER.md", content: "- Lives in Chennai\n- Drinks tea" }),
      ]),
    );

    await user.type(screen.getByLabelText("USER.md"), " and coffee");
    await user.keyboard("{Escape}");
    expect(screen.queryByLabelText("USER.md")).not.toBeInTheDocument();
    expect(row).toHaveFocus();
    expect(api.sent("PUT", "/memory/pages")).toHaveLength(1);
  });

  it("creates a topic with Enter and says what is missing before then", async () => {
    const state: MemoryPagesResponse = { ownerPages: [], botPages: {}, limits: LIMITS };
    api.get("/bots", () => [listed("b1", "Helper Bot")]);
    api.get("/bots/b1", () => bot("b1", "Helper Bot"));
    api.get("/memory/pages", () => state);
    api.put("/memory/pages", (req): MemoryPageSaveResult => {
      const body = req.body as { path: string; content: string };
      return {
        page: page({ id: "p-new", scope: "bot", botId: "b1", ...body }),
        redacted: false,
      };
    });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "New topic for Helper Bot" }));
    const dialog = await screen.findByRole("dialog", { name: "New topic" });
    expect(within(dialog).getByLabelText("Topic name")).toHaveFocus();
    expect(within(dialog).getByText("Name the topic to create it.")).toBeInTheDocument();
    await user.keyboard("Deploy");
    expect(within(dialog).getByText("Write a note to create the topic.")).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/^Notes/), "- Staging on 4100");
    await user.click(within(dialog).getByLabelText("Topic name"));
    await user.keyboard("{Enter}");

    await waitFor(() =>
      expect(api.sent("PUT", "/memory/pages").map((request) => request.body)).toEqual([
        { scope: "bot", botId: "b1", path: "topics/deploy.md", content: "- Staging on 4100" },
      ]),
    );
  });

  it("says why Tidy up is off when the bot is not learning", async () => {
    api.get("/bots", () => [listed("b1", "Helper Bot")]);
    api.get("/bots/b1", () => ({ ...bot("b1", "Helper Bot"), memoryEnabled: false }));
    api.get("/memory/pages", (): MemoryPagesResponse => ({
      ownerPages: [],
      botPages: {},
      limits: LIMITS,
    }));
    renderPage();

    const section = await screen.findByRole("region", { name: "Helper Bot memory" });
    await waitFor(() =>
      expect(within(section).getByRole("button", { name: "Tidy up" })).toBeDisabled(),
    );
    expect(within(section).getByRole("button", { name: "Tidy up" })).toHaveAttribute(
      "title",
      "Turn on learning to tidy up",
    );
  });

  it("puts the default bot and bots that remember something first, and folds the rest", async () => {
    const remembers = page({ id: "p-b2", scope: "bot", botId: "b2", path: "MEMORY.md" });
    api.get("/bots", () => [
      listed("b1", "Quiet One"),
      listed("b2", "Notes Bot"),
      listed("b3", "Quiet Two"),
      { ...listed("b4", "Chief"), isDefault: true },
    ]);
    api.get("/bots/:id", (request) => bot(request.params.id!, "x"));
    api.get("/memory/pages", (): MemoryPagesResponse => ({
      ownerPages: [],
      botPages: { b2: [remembers] },
      limits: LIMITS,
    }));
    const user = userEvent.setup();
    renderPage();

    const fold = await screen.findByRole("button", { name: /2 bots remember nothing yet/ });
    expect(
      screen
        .getAllByRole("region")
        .map((region) => region.getAttribute("aria-label"))
        .filter((label) => label?.endsWith(" memory")),
    ).toEqual(["Shared memory", "Chief memory", "Notes Bot memory"]);
    await user.click(fold);
    expect(screen.getByRole("region", { name: "Quiet One memory" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Quiet Two memory" })).toBeInTheDocument();
  });

  it("opens a bot's memory from its menu link, even when it remembers nothing", async () => {
    api.get("/bots", () => [
      listed("b1", "Quiet One"),
      listed("b2", "Quiet Two"),
      listed("b3", "Quiet Three"),
    ]);
    api.get("/bots/:id", (request) => bot(request.params.id!, "x"));
    api.get("/memory/pages", (): MemoryPagesResponse => ({
      ownerPages: [],
      botPages: {},
      limits: LIMITS,
    }));
    render(
      <AppQueryProvider>
        <GrootUIProvider>
          <MemoryRouter initialEntries={["/memory?bot=b2"]}>
            <MemoryPage />
          </MemoryRouter>
        </GrootUIProvider>
      </AppQueryProvider>,
    );
    const section = await screen.findByRole("region", { name: "Quiet Two memory" });
    expect(within(section).getByLabelText("MEMORY.md")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /2 bots remember nothing yet/ })).toBeInTheDocument();
  });

  it("restores any version from the history, not only the latest", async () => {
    const userMd = page({ id: "p-user", path: "USER.md", content: "- Newest", revision: 3 });
    api.get("/bots", () => []);
    api.get("/memory/pages", (): MemoryPagesResponse => ({
      ownerPages: [userMd],
      botPages: {},
      limits: LIMITS,
    }));
    const revision = (n: number, content: string) => ({
      id: `rev-${n}`,
      pageId: "p-user",
      revision: n,
      source: "user" as const,
      reason: "",
      previousContent: "",
      content,
      previousSummary: "",
      summary: "",
      createdAt: FIXED_NOW,
    });
    api.get("/memory/pages/p-user/revisions", (): MemoryPageRevisionsResponse => ({
      revisions: [revision(3, "- Newest"), revision(2, "- Middle"), revision(1, "- Oldest")],
    }));
    api.put("/memory/pages", (req): MemoryPageSaveResult => ({
      page: { ...userMd, content: (req.body as { content: string }).content, revision: 4 },
      redacted: false,
    }));
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "History for USER.md" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByRole("button", { name: "Restore version 3" })).toBeNull();
    await user.click(await within(dialog).findByRole("button", { name: "Restore version 1" }));
    await waitFor(() =>
      expect(api.sent("PUT", "/memory/pages").map((request) => request.body)).toEqual([
        expect.objectContaining({ path: "USER.md", content: "- Oldest", expectedRevision: 3 }),
      ]),
    );
  });
});
