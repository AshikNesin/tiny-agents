/**
 * @vitest-environment jsdom
 *
 * Sidebar Bots section: pinned bots first, the fold, row state
 * indicators, and the pin action in the row menu.
 */
import React from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vite-plus/test";
import { MemoryRouter } from "react-router-dom";
import { BotsSection } from "@/components/shell/BotsSection";
import { useBotsStore } from "@/store/bots";
import type { Bot, BotListEntry } from "../../../apps/web/src/shared/api/bots";
import type { PeopleMe } from "../../../apps/web/src/shared/api/people";
import type { Task } from "../../../apps/web/src/core-plugins/tasks/contract";
import { ApiFailure, fakeApi } from "../fakes/api";
import { signedInAs, viewerLoaded } from "../fakes/viewer";
import { AppQueryProvider } from "../query-provider";
import { Toaster } from "@groot/ui/sonner";

let api: ReturnType<typeof fakeApi>;

function stored(id: string, pinnedAt: string | null): Bot {
  return {
    id,
    conversationId: id,
    name: `Bot ${id}`,
    description: "",
    systemPrompt: "",
    modelId: "m",
    chatStartedAt: "2026-01-01T00:00:00.000Z",
    lastReadAt: null,
    lastActivityAt: "2026-01-01T00:00:00.000Z",
    lastMessagePreview: null,
    memoryEnabled: true,
    autoReview: false,
    autonomy: "prepare",
    yoloByDefault: false,
    memoryCapturedThrough: null,
    pinnedAt,
    isDefault: false,
    browserProfile: "shared",
    browserPlace: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    toolPermissions: {},
    skillIds: [],
    connectionIds: [],
    connectionCapabilities: [],
    guestIds: [],
  };
}

function bot(id: string, overrides: Partial<BotListEntry> = {}): BotListEntry {
  return {
    id,
    conversationId: id,
    name: `Bot ${id}`,
    description: "",
    modelId: "m",
    lastMessagePreview: null,
    lastActivityAt: "2026-01-01T00:00:00.000Z",
    lastReadAt: null,
    unread: false,
    replying: false,
    approvals: 0,
    questions: 0,
    pinnedAt: null,
    isDefault: false,
    ...overrides,
  };
}

function StoreBots({ activeId }: { activeId: string | null }) {
  const bots = useBotsStore((s) => s.bots);
  return <BotsSection bots={bots} activeId={activeId} />;
}

async function renderSection(bots: BotListEntry[], activeId: string | null = null) {
  useBotsStore.setState({ bots });
  render(
    <MemoryRouter>
      <StoreBots activeId={activeId} />
      <Toaster />
    </MemoryRouter>,
    { wrapper: AppQueryProvider },
  );
  await viewerLoaded(api);
}

const user = userEvent.setup();

let tasks: Task[] = [];

beforeEach(() => {
  api = fakeApi();
  signedInAs(api, "owner");
  tasks = [];
  api.get("/tasks", () => ({ tasks, asks: [], needsYou: 0 }));
});

function runningTask(botId: string): Task {
  return {
    id: `t-${botId}`,
    title: "Summarise AI news",
    description: "",
    status: "in_progress",
    priority: "medium",
    dueAt: null,
    completedAt: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    bot: { id: botId, name: `Bot ${botId}` },
    conversationId: `task-${botId}`,
    origin: "you",
    phase: "running",
    ask: null,
    unread: false,
    snoozedUntil: null,
    result: null,
    trouble: null,
    waitingFor: null,
    closeProposed: false,
    waits: { approvals: 0, questions: 0 },
    code: [],
  };
}

const rowNames = () =>
  screen.getAllByRole("link").map((link) => within(link).getByText(/^Bot /).textContent);

describe("BotsSection", () => {
  it("says there are no bots only once the list has loaded", async () => {
    useBotsStore.setState({ loading: true });
    await renderSection([]);
    expect(screen.queryByText("No bots yet.")).toBeNull();

    act(() => useBotsStore.setState({ loading: false }));

    expect(screen.getByText("No bots yet.")).toBeTruthy();
  });

  it("is one flat list under a Bots heading, with no Pinned or Recent labels", async () => {
    await renderSection([bot("a"), bot("p", { pinnedAt: "2026-01-02T00:00:00.000Z" })]);
    expect(screen.getByRole("button", { name: "Bots" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByText("Pinned")).not.toBeInTheDocument();
    expect(screen.queryByText("Recent")).not.toBeInTheDocument();
  });

  it("lists pinned bots above recent ones", async () => {
    await renderSection([bot("a"), bot("p", { pinnedAt: "2026-01-02T00:00:00.000Z" })]);
    expect(rowNames()).toEqual(["Bot p", "Bot a"]);
  });

  it("folds after 5 recent bots and expands on Show more", async () => {
    const bots = Array.from({ length: 11 }, (_, i) =>
      bot(`b${i}`, { lastActivityAt: `2026-01-${String(20 - i).padStart(2, "0")}T00:00:00.000Z` }),
    );
    await renderSection(bots);
    expect(screen.getAllByRole("link")).toHaveLength(5);
    await user.click(screen.getByRole("button", { name: "Show 6 more" }));
    expect(screen.getAllByRole("link")).toHaveLength(11);
    await user.click(screen.getByRole("button", { name: "Show less" }));
    expect(screen.getAllByRole("link")).toHaveLength(5);
  });

  it("marks the open bot as the current page", async () => {
    await renderSection([bot("a"), bot("b")], "b");
    expect(screen.getByRole("link", { name: "Bot b" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Bot a" })).not.toHaveAttribute("aria-current");
  });

  it("lists every bot, with what waits on you and an unread dot", async () => {
    await renderSection([
      bot("a", { approvals: 2 }),
      bot("b", { replying: true }),
      bot("c", { unread: true }),
    ]);
    expect(rowNames()).toEqual(["Bot a", "Bot b", "Bot c"]);
    expect(screen.getByRole("img", { name: "2 awaiting approval" })).toHaveTextContent("2");
    expect(screen.getByRole("status", { name: "Replying" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Unread" })).toBeInTheDocument();
  });

  it("marks a bot busy while one of its tasks is running, though its own chat is idle", async () => {
    tasks = [runningTask("r")];
    await renderSection([bot("r"), bot("idle")]);
    expect(await screen.findByRole("status", { name: "Working on a task" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Bot r, working" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Bot idle" })).toBeInTheDocument();
  });

  it("pins a bot from the row menu", async () => {
    api.post("/bots/a/pin", () => stored("a", "2026-01-05T00:00:00.000Z"));
    await renderSection([bot("a")]);
    await user.click(screen.getByRole("button", { name: "Bot a actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Pin" }));
    await waitFor(() =>
      expect(api.sent("POST", "/bots/a/pin").map((request) => request.body)).toEqual([
        { pinned: true },
      ]),
    );
    await waitFor(() =>
      expect(useBotsStore.getState().bots[0].pinnedAt).toBe("2026-01-05T00:00:00.000Z"),
    );
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Bot a actions" }));
    expect(await screen.findByRole("menuitem", { name: "Unpin" })).toBeInTheDocument();
  });

  it("makes a bot the one default from the row menu, and marks it in the list", async () => {
    api.put("/bots/b/default", () => ({ ...stored("b", null), isDefault: true }));
    await renderSection([bot("a", { isDefault: true }), bot("b")]);
    expect(
      within(screen.getByRole("link", { name: "Bot a" })).getByLabelText("Default bot"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Bot b actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Make default" }));

    await waitFor(() =>
      expect(api.sent("PUT", "/bots/b/default").map((request) => request.body)).toEqual([
        { isDefault: true },
      ]),
    );
    expect(useBotsStore.getState().bots.map((entry) => [entry.id, entry.isDefault])).toEqual([
      ["a", false],
      ["b", true],
    ]);
    expect(
      within(screen.getByRole("link", { name: "Bot b" })).getByLabelText("Default bot"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("link", { name: "Bot a" })).queryByLabelText("Default bot"),
    ).toBeNull();
    await user.click(screen.getByRole("button", { name: "Bot b actions" }));
    expect(await screen.findByRole("menuitem", { name: "Remove as default" })).toBeInTheDocument();
  });

  it("says who the default is after Make default, and Undo puts the old one back", async () => {
    api.put("/bots/b/default", () => ({ ...stored("b", null), isDefault: true }));
    api.put("/bots/a/default", () => ({ ...stored("a", null), isDefault: true }));
    await renderSection([bot("a", { isDefault: true }), bot("b")]);
    await user.click(screen.getByRole("button", { name: "Bot b actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Make default" }));

    expect(await screen.findByText("Bot b is your default")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(api.sent("PUT", "/bots/a/default").map((request) => request.body)).toEqual([
        { isDefault: true },
      ]),
    );
    expect(useBotsStore.getState().bots.find((entry) => entry.isDefault)?.id).toBe("a");
  });

  it("marks pinned bots with a pin", async () => {
    await renderSection([bot("a", { pinnedAt: "2026-01-05T00:00:00.000Z" }), bot("b")]);
    expect(
      within(screen.getByRole("link", { name: "Bot a" })).getByLabelText("Pinned"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("link", { name: "Bot b" })).queryByLabelText("Pinned"),
    ).toBeNull();
  });

  it("deletes a bot from the row menu at once, and Undo brings it back unsent", async () => {
    api.get("/bots", () => [bot("a"), bot("b")]);
    await renderSection([bot("a"), bot("b")]);
    await user.click(screen.getByRole("button", { name: "Bot a actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));

    expect(await screen.findByText("Deleted Bot a")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Bot a" })).toBeNull();
    expect(api.sent("DELETE", "/bots/a")).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("link", { name: "Bot a" })).toBeInTheDocument();
    window.dispatchEvent(new Event("pagehide"));
    expect(api.sent("DELETE", "/bots/a")).toHaveLength(0);
  });

  it("sends a pending delete when the page goes away, so leaving never loses it", async () => {
    api.get("/bots", () => [bot("b")]);
    api.delete("/bots/a", () => stored("a", null));
    await renderSection([bot("a"), bot("b")]);
    await user.click(screen.getByRole("button", { name: "Bot a actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    expect(api.sent("DELETE", "/bots/a")).toHaveLength(0);

    window.dispatchEvent(new Event("pagehide"));
    await waitFor(() => expect(api.sent("DELETE", "/bots/a")).toHaveLength(1));
  });

  it("rolls the pin back when the server refuses", async () => {
    api.post("/bots/a/pin", () => {
      throw new ApiFailure(403, "nope");
    });
    await renderSection([bot("a")]);
    await user.click(screen.getByRole("button", { name: "Bot a actions" }));
    await user.click(await screen.findByRole("menuitem", { name: "Pin" }));
    await waitFor(() => expect(api.sent("POST", "/bots/a/pin")).toHaveLength(1));
    await waitFor(() => expect(useBotsStore.getState().bots[0].pinnedAt).toBeNull());
  });
});

describe("BotsSection while /people/me is unanswered", () => {
  it("hides New bot until the viewer is known to be the owner", async () => {
    let answer: (value: PeopleMe) => void = () => undefined;
    api.get("/people/me", () => new Promise<PeopleMe>((resolve) => (answer = resolve)));
    await renderSection([bot("a")]);

    expect(screen.queryByRole("button", { name: "New bot" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Bot a actions" })).not.toBeInTheDocument();

    await act(async () => answer({ guest: false }));
    expect(await screen.findByRole("button", { name: "New bot" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Bot a actions" })).toBeInTheDocument();
  });
});
